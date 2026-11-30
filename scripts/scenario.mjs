#!/usr/bin/env node
/**
 * End-to-end scenario runner (lab operator + evaluator tool).
 *
 *   node scripts/scenario.mjs a|b [--remediate] [--no-reset] [--expect client_config|downstream|insufficient] [--tag name]
 *
 * 1. starts a lab run through the API (same call as the Lab page)
 * 2. waits for the real Prometheus → Alertmanager → API incident and its investigation
 * 3. prints the diagnosis and, with --remediate, requests a proposal, waits for
 *    verification, approves the exact identity and requests the draft PR
 * 4. resets the lab and waits until the alert resolves (unless --no-reset)
 * Writes a JSON record to docs/evaluation/runs/. Exits non-zero on timeout or mismatch.
 */
import { existsSync, mkdirSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(join(ROOT, ".env"))) process.loadEnvFile(join(ROOT, ".env"));

const API = process.env.API_URL ?? "http://localhost:3001";
const SECRET = process.env.REANIMATE_API_SECRET;
const args = process.argv.slice(2);
const which = args[0];
if (!["a", "b"].includes(which) || !SECRET) {
  console.error("usage: node scripts/scenario.mjs a|b [--remediate] [--no-reset] [--expect label]   (needs .env)");
  process.exit(2);
}
const remediate = args.includes("--remediate");
const reset = !args.includes("--no-reset");
const expect = args.includes("--expect") ? args[args.indexOf("--expect") + 1] : null;
const tag = args.includes("--tag") ? args[args.indexOf("--tag") + 1] : `scenario-${which}`;

const log = (...m) => console.log(new Date().toISOString().slice(11, 19), ...m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${SECRET}`, ...(init.headers ?? {}) },
  });
  const body = await res.text();
  if (!res.ok && res.status !== 202) throw new Error(`${init.method ?? "GET"} ${path} → ${res.status} ${body.slice(0, 200)}`);
  return body ? JSON.parse(body) : {};
}
async function until(label, fn, timeoutMs, everyMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await sleep(everyMs);
  }
}

const record = { scenario: which, startedAt: new Date().toISOString(), steps: [] };
const step = (name, data = {}) => {
  record.steps.push({ at: new Date().toISOString(), name, ...data });
  log(name, Object.keys(data).length ? JSON.stringify(data) : "");
};

let runId;
try {
  const status = await api("/v1/lab/status");
  if (!status.readiness.ready) throw new Error(`lab not ready: ${JSON.stringify(status.readiness.checks.filter((c) => !c.passed))}`);

  const t0 = Date.now();
  ({ runId } = await api("/v1/lab/runs", {
    method: "POST",
    body: JSON.stringify({ scenario: which === "a" ? "scenario_a" : "scenario_b", settings: { trafficRps: 5, ttlSeconds: 480 }, idempotencyKey: randomUUID() }),
  }));
  step("lab run started", { runId });

  const run = await until("incident", async () => {
    const s = await api("/v1/lab/status");
    const r = s.activeRun ?? s.lastRun;
    if (r?.status === "failed") throw new Error(`lab run failed: ${r.failureReason}`);
    return r?.linkedIncidentId ? r : null;
  }, 240_000);
  const incidentId = run.linkedIncidentId;
  step("incident detected", { incidentId, secondsSinceStart: Math.round((Date.now() - t0) / 1000), traffic: run.traffic });

  const inv = await until("investigation", async () => {
    const d = await api(`/v1/incidents/${incidentId}`);
    const i = d.investigations.at(-1);
    return i && ["hypothesis_ready", "insufficient_evidence", "failed"].includes(i.state) ? i : null;
  }, 240_000);
  const detail = await api(`/v1/investigations/${inv.id}`);
  const top = detail.hypotheses[0];
  step("investigation complete", {
    investigationId: inv.id,
    state: inv.state,
    model: detail.investigation.model,
    modelCalls: detail.investigation.modelCallCount,
    tokens: (detail.investigation.promptTokens ?? 0) + (detail.investigation.completionTokens ?? 0),
    evidence: detail.evidence.length,
    confidence: top?.confidence,
    hypothesis: top?.summary,
  });
  record.incidentId = incidentId;
  record.investigationId = inv.id;

  if (remediate && inv.state !== "hypothesis_ready") {
    step("remediation not eligible", { reason: `investigation is ${inv.state}` });
    record.remediation = { notEligible: inv.state };
  } else if (remediate) {
    await api(`/v1/investigations/${inv.id}/proposals`, { method: "POST", body: "{}" });
    const outcome = await until("proposal decision", async () => {
      const d = await api(`/v1/investigations/${inv.id}`);
      const p = d.proposals[0];
      if (p && ["awaiting_approval", "validation_failed"].includes(p.state)) return { proposal: p };
      const ev = (await api(`/v1/incidents/${incidentId}`)).recentEvents.find((e) => e.kind === "remediation_withheld");
      return ev ? { withheld: ev.summary } : null;
    }, 120_000, 3000);

    if (outcome.withheld) {
      step("remediation withheld", { reason: outcome.withheld });
      record.remediation = { withheld: outcome.withheld };
    } else {
      const { proposal } = await api(`/v1/proposals/${outcome.proposal.id}`);
      step("proposal verified", { proposalId: proposal.id, state: proposal.state, diffHash: proposal.diffHash.slice(0, 16), baseSha: proposal.baseSha.slice(0, 8) });
      if (proposal.state !== "awaiting_approval") throw new Error("verification failed");
      await api(`/v1/proposals/${proposal.id}/approve`, {
        method: "POST",
        body: JSON.stringify({ proposalVersion: proposal.version, diffHash: proposal.diffHash, baseSha: proposal.baseSha, policyVersion: proposal.policyVersion }),
      });
      step("approved exact diff identity");
      await api(`/v1/proposals/${proposal.id}/pull-request`, { method: "POST", body: JSON.stringify({ idempotencyKey: randomUUID() }) });
      const pr = await until("draft PR", async () => {
        const r = await api(`/v1/proposals/${proposal.id}/pull-request`, { method: "POST", body: JSON.stringify({ idempotencyKey: randomUUID() }) });
        if (r.prUrl) return r;
        const p = (await api(`/v1/proposals/${proposal.id}`)).proposal;
        if (["pr_failed", "stale"].includes(p.state)) throw new Error(`PR ${p.state}: ${p.staleReason ?? ""}`);
        return null;
      }, 120_000, 4000);
      step("draft PR opened", { prUrl: pr.prUrl });
      record.remediation = { proposalId: proposal.id, prUrl: pr.prUrl };
    }
  }

  if (expect) {
    const label = inv.state === "insufficient_evidence" ? "insufficient"
      : /deploy|config|revision|regress|reduc|lower/i.test(top?.summary ?? "") && !/^.{0,80}(payment|downstream).{0,40}(latenc|slow|degrad)/i.test(top?.summary ?? "")
        ? "client_config" : "downstream";
    record.expected = expect;
    record.classified = label;
    step("evaluation", { expected: expect, classified: label, match: label === expect });
    if (label !== expect) process.exitCode = 1;
  }
} catch (err) {
  step("error", { message: err.message });
  process.exitCode = 1;
} finally {
  if (reset && runId) {
    try {
      await api(`/v1/lab/runs/${runId}/reset`, { method: "POST", body: "{}" });
      await until("reset", async () => (await api("/v1/lab/status")).activeRun ? null : true, 120_000, 3000);
      step("lab reset to baseline");
      if (record.incidentId) {
        await until("alert resolved", async () => (await api(`/v1/incidents/${record.incidentId}`)).incident.status === "resolved", 300_000, 10_000);
        step("incident resolved by Alertmanager");
      }
    } catch (err) {
      step("reset error", { message: err.message });
      process.exitCode = 1;
    }
  }
  record.finishedAt = new Date().toISOString();
  const dir = join(ROOT, "docs/evaluation/runs");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${record.startedAt.replace(/[:.]/g, "-")}-${tag}.json`);
  writeFileSync(file, JSON.stringify(record, null, 2));
  log("record:", file.replace(ROOT + "/", ""));
}
