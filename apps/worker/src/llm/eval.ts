/**
 * Model evaluation over recorded investigations (evaluator tool, not the investigator).
 *
 *   node dist/llm/eval.js <investigationId>=<expected> [...] --models m1,m2,...
 *
 * expected: client_config | downstream | insufficient
 * Each stored prompt (the exact bounded, redacted bundle the investigator used) is
 * replayed against every model through the same adapter and validator. The expected
 * label comes from the evaluator on the command line and never reaches the model.
 * Classification of the top hypothesis is a keyword heuristic, printed with the text
 * so a human can check it.
 */
import { writeFile, mkdir } from "fs/promises";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { loadEnv, getPool } from "@reanimate/core";
import { loadWorkerConfig } from "../config.js";
import { callLLM } from "./adapter.js";

loadEnv();
const config = loadWorkerConfig();
const __dirname = dirname(fileURLToPath(import.meta.url));

type Label = "client_config" | "downstream" | "insufficient" | "other";

function classify(outcome: string, summary: string): Label {
  if (outcome === "insufficient_evidence") return "insufficient";
  const s = summary.toLowerCase();
  const client = /(deploy|config|revision|commit|lower(ed)?|reduc|regress).*(timeout|deadline)|(timeout|deadline).*(deploy|config|revision|reduc|lower(ed)?|regress|100 ?ms)/.test(s);
  const downstream = /(payment|downstream|dependency).*(latenc|slow|degrad|1[,.]?5|1500)|(latenc|slow|degrad).*(payment|downstream|dependency)/.test(s);
  if (client && !downstream) return "client_config";
  if (downstream && !client) return "downstream";
  if (client && downstream) return /deploy|config|revision|regress/.test(s.slice(0, 120)) ? "client_config" : "downstream";
  return "other";
}

const args = process.argv.slice(2);
const modelsArg = args.find((a) => a.startsWith("--models="))?.slice(9) ?? args[args.indexOf("--models") + 1];
const models = (modelsArg ?? config.LLM_MODEL).split(",").map((m) => m.trim()).filter(Boolean);
const cases = args
  .filter((a) => a.includes("=") && !a.startsWith("--"))
  .map((a) => {
    const [id, expected] = a.split("=");
    return { id: id!, expected: expected as Label };
  });

if (cases.length === 0 || config.LLM_PROVIDER === "mock") {
  console.error("usage: node dist/llm/eval.js <investigationId>=<expected> ... --models m1,m2 (requires a real LLM endpoint)");
  process.exit(1);
}

const pool = getPool();
const rows: Array<Record<string, unknown>> = [];

for (const c of cases) {
  const inv = await pool.query<{ input_prompt: string | null }>("SELECT input_prompt FROM investigations WHERE id = $1", [c.id]);
  const prompt = inv.rows[0]?.input_prompt;
  if (!prompt) {
    console.error(`no stored prompt for ${c.id}`);
    continue;
  }
  const ids = [...prompt.matchAll(/ID: ([0-9a-f-]{36})/g)].map((m) => m[1]!);

  for (const model of models) {
    const started = Date.now();
    try {
      // Same budget and schema-repair behaviour as the production investigation (max 3 calls)
      let r: Awaited<ReturnType<typeof callLLM>> | undefined;
      let lastError = "";
      let calls = 0;
      let spent = { p: 0, c: 0 };
      for (let attempt = 0; attempt < 3 && !r; attempt++) {
        calls++;
        const p = attempt > 0 && lastError && !/HTTP 5|API error (4|5)\d\d|rate limited/i.test(lastError)
          ? `${prompt}\n\nYOUR PREVIOUS ANSWER WAS REJECTED: ${lastError.slice(0, 400)}\nReturn corrected JSON only.`
          : prompt;
        try {
          r = await callLLM(p, ids, { ...config, LLM_MODEL: model });
        } catch (e) {
          lastError = e instanceof Error ? e.message : String(e);
          const u = (e as { usage?: { promptTokens: number; completionTokens: number } }).usage;
          if (u) spent = { p: spent.p + u.promptTokens, c: spent.c + u.completionTokens };
          if (/API error 4\d\d/.test(lastError)) break; // access/config errors are not retryable
        }
      }
      if (!r) throw new Error(lastError);
      r.promptTokens += spent.p;
      r.completionTokens += spent.c;
      (r as unknown as { calls: number }).calls = calls;
      const top = r.response.hypotheses?.[0];
      const label = classify(r.response.outcome, top?.summary ?? "");
      rows.push({
        case: c.id.slice(0, 8), expected: c.expected, model, outcome: r.response.outcome, label,
        correct: label === c.expected, confidence: top?.confidence ?? "-",
        cited: (top?.supportingEvidenceIds.length ?? 0) + (top?.contradictingEvidenceIds.length ?? 0),
        latencyMs: Date.now() - started, promptTokens: r.promptTokens, completionTokens: r.completionTokens,
        calls: (r as unknown as { calls: number }).calls,
        summary: (top?.summary ?? r.response.missingSources?.join(", ") ?? "").slice(0, 220),
      });
    } catch (err) {
      rows.push({
        case: c.id.slice(0, 8), expected: c.expected, model, outcome: "error", label: "other", correct: false,
        confidence: "-", cited: 0, latencyMs: Date.now() - started, promptTokens: 0, completionTokens: 0,
        summary: (err instanceof Error ? err.message : String(err)).slice(0, 220),
      });
    }
    const last = rows[rows.length - 1]!;
    console.log(`${String(last["case"])} ${model.padEnd(28)} ${String(last["outcome"]).padEnd(22)} ${String(last["label"]).padEnd(14)} ${last["correct"] ? "OK " : "MISS"} ${last["latencyMs"]}ms calls=${last["calls"] ?? "-"} tokens=${Number(last["promptTokens"]) + Number(last["completionTokens"])}`);
  }
}

const outDir = join(__dirname, "../../../../docs/evaluation");
await mkdir(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
await writeFile(join(outDir, `model-eval-${stamp}.json`), JSON.stringify({ endpoint: new URL(config.LLM_BASE_URL!).host, models, cases, rows }, null, 2));
console.log(`\nwrote docs/evaluation/model-eval-${stamp}.json`);
await pool.end();
