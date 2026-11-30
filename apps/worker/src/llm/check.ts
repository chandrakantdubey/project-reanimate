/**
 * Connectivity check for the configured LLM endpoint.
 * Usage: pnpm --filter @reanimate/worker llm:check
 *
 * Sends one tiny request through the same adapter the investigation uses and
 * reports model, token usage and latency. Never prints the API key.
 */
import { loadEnv } from "@reanimate/core";
import { loadWorkerConfig } from "../config.js";
import { callLLM } from "./adapter.js";

loadEnv();
const config = loadWorkerConfig();

if (config.LLM_PROVIDER === "mock") {
  console.log("LLM is in mock mode (LLM_BASE_URL not set or LLM_PROVIDER=mock). Nothing to check.");
  process.exit(0);
}

const evidenceId = "00000000-0000-4000-8000-000000000001";
const prompt = `Connectivity check. Return exactly this JSON and nothing else:
{"outcome":"hypotheses","hypotheses":[{"summary":"connectivity ok","confidence":"low","supportingEvidenceIds":["${evidenceId}"],"contradictingEvidenceIds":[],"alternatives":[],"validationPlan":[]}]}`;

const started = Date.now();
try {
  const result = await callLLM(prompt, [evidenceId], config);
  console.log("OK");
  console.log(`  endpoint : ${config.LLM_BASE_URL}`);
  console.log(`  model    : ${result.model}`);
  console.log(`  outcome  : ${result.response.outcome}`);
  console.log(`  tokens   : ${result.promptTokens} prompt / ${result.completionTokens} completion`);
  console.log(`  latency  : ${Date.now() - started} ms`);
} catch (err) {
  console.error("FAILED:", err instanceof Error ? err.message : String(err));
  process.exit(1);
}
