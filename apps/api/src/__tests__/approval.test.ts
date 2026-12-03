/**
 * Mandatory invariants from .kiro/steering/testing.md, checked against the real API and database:
 * - approval only succeeds against `awaiting_approval` with the exact identity triple (property)
 * - at most one active lab run per environment (database constraint)
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { randomBytes, randomUUID } from "crypto";
import type { FastifyInstance } from "fastify";
import type { Pool } from "@reanimate/core";

process.env["DATABASE_URL"] = process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"] ?? "postgresql://reanimate:reanimate_local@localhost:5432/reanimate";
process.env["REANIMATE_API_SECRET"] = "test-secret-0123456789abcdef0123456789a";
process.env["ALERTMANAGER_WEBHOOK_SECRET"] = "test-alertmanager-secret-01234567";

const SECRET = process.env["REANIMATE_API_SECRET"];
const PROJECT = "00000000-0000-0000-0000-000000000001";
let app: FastifyInstance;
let pool: Pool;
let proposalId: string;
let incidentId: string;
const identity = {
  proposalVersion: 1,
  diffHash: "a".repeat(64),
  baseSha: "b".repeat(40),
  policyVersion: "v1",
};

beforeAll(async () => {
  delete process.env["PUBLIC_ORIGIN"];
  const { buildServer } = await import("../server.js");
  const { runMigrations } = await import("@reanimate/core");
  const built = await buildServer();
  app = built.app;
  pool = built.pool;
  await runMigrations(pool);
  await app.ready();
  const inc = await pool.query<{ id: string }>(
    `INSERT INTO incidents (project_id, fingerprint, alertname, service, environment, severity, starts_at)
     VALUES ($1, $2, 'TestAlert', 'checkout', 'approval-test', 'critical', now()) RETURNING id`,
    [PROJECT, `approval-${randomBytes(4).toString("hex")}`]
  );
  incidentId = inc.rows[0]!.id;
  const inv = await pool.query<{ id: string }>(
    "INSERT INTO investigations (incident_id, state) VALUES ($1, 'hypothesis_ready') RETURNING id",
    [incidentId]
  );
  const prop = await pool.query<{ id: string }>(
    `INSERT INTO patch_proposals
       (incident_id, investigation_id, repo, base_branch, base_sha, action, diff_content, diff_hash, policy_version, state, version)
     VALUES ($1, $2, 'o/r', 'main', $3, '{}', 'diff', $4, $5, 'awaiting_approval', $6) RETURNING id`,
    [incidentId, inv.rows[0]!.id, identity.baseSha, identity.diffHash, identity.policyVersion, identity.proposalVersion]
  );
  proposalId = prop.rows[0]!.id;
});

afterAll(async () => {
  await pool.query("DELETE FROM audit_events WHERE entity_id = $1", [proposalId]);
  await pool.query("DELETE FROM approvals WHERE proposal_id = $1", [proposalId]).catch(() => {});
  await pool.query("DELETE FROM patch_proposals WHERE id = $1", [proposalId]);
  await pool.query("DELETE FROM investigations WHERE incident_id = $1", [incidentId]);
  await pool.query("DELETE FROM incident_events WHERE incident_id = $1", [incidentId]);
  await pool.query("DELETE FROM incidents WHERE id = $1", [incidentId]);
  await app.close();
  await pool.end();
});

function approve(body: Record<string, unknown>) {
  return app.inject({
    method: "POST",
    url: `/v1/proposals/${proposalId}/approve`,
    headers: { authorization: `Bearer ${SECRET}` },
    payload: body,
  });
}

/** One identity field changed to a different valid-looking value */
const tampered = fc.oneof(
  fc.integer({ min: 2, max: 1000 }).map((v) => ({ ...identity, proposalVersion: v })),
  fc.stringMatching(/^[0-9a-f]{64}$/).filter((h) => h !== identity.diffHash).map((h) => ({ ...identity, diffHash: h })),
  fc.stringMatching(/^[0-9a-f]{40}$/).filter((s) => s !== identity.baseSha).map((s) => ({ ...identity, baseSha: s })),
  fc.constantFrom("v0", "v2", "v1-old", "V1").map((p) => ({ ...identity, policyVersion: p }))
);

describe("approval binding", () => {
  test.prop([tampered], { numRuns: 25 })("any drift in version, diff hash, base SHA or policy is refused (409) and changes nothing", async (body) => {
    const res = await approve(body);
    expect(res.statusCode).toBe(409);
    const state = await pool.query("SELECT state FROM patch_proposals WHERE id = $1", [proposalId]);
    expect(state.rows[0].state).toBe("awaiting_approval");
  });

  test.prop([fc.constantFrom("patch_proposed", "verifying", "validation_failed", "rejected", "approved", "pr_pending", "pr_opened", "stale")], { numRuns: 8 })(
    "the exact identity is still refused unless the proposal is awaiting approval",
    async (state) => {
      await pool.query("UPDATE patch_proposals SET state = $2 WHERE id = $1", [proposalId, state]);
      const res = await approve(identity);
      expect(res.statusCode).toBe(409);
      const after = await pool.query("SELECT state FROM patch_proposals WHERE id = $1", [proposalId]);
      expect(after.rows[0].state).toBe(state);
      await pool.query("UPDATE patch_proposals SET state = 'awaiting_approval' WHERE id = $1", [proposalId]);
    }
  );

  it("the exact identity without a passing sandbox verification is refused", async () => {
    const res = await approve(identity);
    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body).detail).toMatch(/no passing verification/i);
  });
});

describe("lab runs", () => {
  test.prop([fc.constantFrom("preparing", "healthy", "injecting", "observing", "resetting"), fc.constantFrom("preparing", "healthy", "injecting", "observing", "resetting")], { numRuns: 10 })(
    "the database refuses a second active run in the same environment",
    async (a, b) => {
      const env = `pbt-${randomUUID()}`;
      await pool.query("INSERT INTO lab_runs (environment, status, settings, expires_at) VALUES ($1, $2, '{}', now())", [env, a]);
      await expect(
        pool.query("INSERT INTO lab_runs (environment, status, settings, expires_at) VALUES ($1, $2, '{}', now())", [env, b])
      ).rejects.toMatchObject({ code: "23505" });
      await pool.query("DELETE FROM lab_runs WHERE environment = $1", [env]);
    }
  );
});
