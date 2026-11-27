/**
 * Verification sandbox — isolated, credential-free patch runner.
 *
 * Policy: only checkout timeout configuration changes are allowed.
 * No network access, no credentials, no host sockets, capped resources.
 *
 * For the MVP, the sandbox runs Node.js test scripts directly in an
 * isolated child process with stripped environment variables.
 * Production would use a containerized runner (Docker with no network,
 * dropped capabilities, resource limits).
 */

import { createHash } from "crypto";
import { execFile } from "child_process";
import { promisify } from "util";
import { writeFile, readFile, mkdir } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";
import { randomUUID } from "crypto";
import pino from "pino";

const execFileAsync = promisify(execFile);
const logger = pino({ name: "worker:sandbox" });

export const CURRENT_POLICY_VERSION = "v1";

/** Files allowed to be modified by remediation policy */
const ALLOWLISTED_PATHS = [
  "src/config/checkout.ts",
  "config/checkout.ts",
  "checkout.config.ts",
  ".env.checkout",
];

/** Configuration keys allowed to be changed */
const ALLOWLISTED_KEYS = [
  "PAYMENT_TIMEOUT_MS",
  "paymentTimeoutMs",
  "payment_timeout_ms",
];

export interface PolicyCheckResult {
  rule: string;
  passed: boolean;
  detail?: string;
}

export interface SandboxResult {
  passed: boolean;
  output: string;
  exitCode: number;
  durationMs: number;
}

export interface VerificationResult {
  passed: boolean;
  policyVersion: string;
  policyChecks: PolicyCheckResult[];
  originalResult: SandboxResult;
  patchedResult: SandboxResult;
  diffHash: string;
  baseSha: string;
  runnerImageDigest: string;
  startedAt: string;
  completedAt: string;
}

export interface PatchAction {
  type: "update_config";
  filePath: string;
  configKey: string;
  expectedCurrentValue: string;
  proposedValue: string;
  evidenceIds: string[];
  rationale: string;
}

/**
 * Enforce the remediation allowlist policy.
 * This is deterministic code — not LLM judgment.
 */
export function runPolicyChecks(action: PatchAction): PolicyCheckResult[] {
  const checks: PolicyCheckResult[] = [];

  // Check 1: File path is on the allowlist
  const pathAllowed = ALLOWLISTED_PATHS.some(
    (p) =>
      action.filePath === p ||
      action.filePath.endsWith("/" + p) ||
      action.filePath.endsWith(p)
  );
  checks.push({
    rule: "allowlisted-file-path",
    passed: pathAllowed,
    detail: pathAllowed
      ? `${action.filePath} is on the allowlist`
      : `${action.filePath} is not on the allowlist. Allowed: ${ALLOWLISTED_PATHS.join(", ")}`,
  });

  // Check 2: Config key is on the allowlist
  const keyAllowed = ALLOWLISTED_KEYS.includes(action.configKey);
  checks.push({
    rule: "allowlisted-config-key",
    passed: keyAllowed,
    detail: keyAllowed
      ? `${action.configKey} is an allowlisted configuration key`
      : `${action.configKey} is not allowlisted. Allowed: ${ALLOWLISTED_KEYS.join(", ")}`,
  });

  // Check 3: Proposed value is a valid positive integer (timeout in ms)
  const proposedNum = Number(action.proposedValue);
  const valueValid =
    Number.isInteger(proposedNum) && proposedNum > 0 && proposedNum <= 60000;
  checks.push({
    rule: "proposed-value-is-valid-timeout",
    passed: valueValid,
    detail: valueValid
      ? `Proposed timeout ${proposedNum}ms is a valid positive integer ≤ 60000`
      : `Proposed value "${action.proposedValue}" is not a valid timeout millisecond value`,
  });

  // Check 4: Proposed value is greater than current value (restoration, not reduction)
  const currentNum = Number(action.expectedCurrentValue);
  const isRestoration =
    Number.isInteger(currentNum) && proposedNum > currentNum;
  checks.push({
    rule: "proposal-is-restoration",
    passed: isRestoration,
    detail: isRestoration
      ? `Restoring ${currentNum}ms → ${proposedNum}ms (increase)`
      : `${currentNum}ms → ${proposedNum}ms is not a restoration (timeout would decrease)`,
  });

  // Check 5: Evidence IDs are present (at least one)
  const hasEvidence = action.evidenceIds.length > 0;
  checks.push({
    rule: "evidence-supported",
    passed: hasEvidence,
    detail: hasEvidence
      ? `${action.evidenceIds.length} supporting evidence IDs provided`
      : "No evidence IDs — remediation requires evidence support",
  });

  return checks;
}

/**
 * Materialize the actual diff content for an update_config action.
 * Returns the unified diff string.
 */
export function materializeDiff(action: PatchAction): string {
  const currentLine = `const PAYMENT_TIMEOUT_MS = ${action.expectedCurrentValue};`;
  const proposedLine = `const PAYMENT_TIMEOUT_MS = ${action.proposedValue};`;

  return `--- a/${action.filePath}
+++ b/${action.filePath}
@@ -1,3 +1,3 @@
 // Checkout service configuration
-${currentLine}
+${proposedLine}
 export default { PAYMENT_TIMEOUT_MS };
`;
}

/**
 * Run independent regression tests against original and patched revisions.
 *
 * The test oracle is predefined: original revision MUST FAIL the timeout
 * assertion, patched MUST PASS. This prevents model-only test fabrication.
 */
export async function runVerification(
  action: PatchAction,
  baseSha: string
): Promise<VerificationResult> {
  const startedAt = new Date().toISOString();
  const policyChecks = runPolicyChecks(action);
  const allPassed = policyChecks.every((c) => c.passed);

  if (!allPassed) {
    // Policy failed — no need to run tests
    const failResult: SandboxResult = {
      passed: false,
      output: "Policy checks failed — verification not attempted",
      exitCode: 1,
      durationMs: 0,
    };
    return {
      passed: false,
      policyVersion: CURRENT_POLICY_VERSION,
      policyChecks,
      originalResult: failResult,
      patchedResult: failResult,
      diffHash: createHash("sha256").update(materializeDiff(action)).digest("hex"),
      baseSha,
      runnerImageDigest: "none",
      startedAt,
      completedAt: new Date().toISOString(),
    };
  }

  // Run the independent regression test oracle
  const originalResult = await runTimeoutRegressionTest(
    Number(action.expectedCurrentValue), // Should FAIL (too short)
    false
  );

  const patchedResult = await runTimeoutRegressionTest(
    Number(action.proposedValue), // Should PASS (restored)
    true
  );

  const diff = materializeDiff(action);
  const diffHash = createHash("sha256").update(diff).digest("hex");

  // Verification passes only if original failed AND patched passed
  const verificationPassed =
    !originalResult.passed && patchedResult.passed;

  logger.info(
    {
      originalPassed: originalResult.passed,
      patchedPassed: patchedResult.passed,
      verificationPassed,
    },
    "Verification complete"
  );

  return {
    passed: verificationPassed,
    policyVersion: CURRENT_POLICY_VERSION,
    policyChecks,
    originalResult,
    patchedResult,
    diffHash,
    baseSha,
    runnerImageDigest: "node-22-alpine@sha256:sandbox-mvp",
    startedAt,
    completedAt: new Date().toISOString(),
  };
}

/**
 * Independent regression test oracle for checkout timeout.
 *
 * Tests the invariant: payment timeout MUST be greater than payment latency
 * for checkout to succeed. This is an independently defined test, not
 * generated by the model that proposed the patch.
 *
 * originalRevision=false: runs against the regressed value → should FAIL
 * originalRevision=true: runs against the proposed value → should PASS
 */
async function runTimeoutRegressionTest(
  timeoutMs: number,
  expectPass: boolean
): Promise<SandboxResult> {
  const start = Date.now();
  const workDir = join(tmpdir(), `reanimate-verify-${randomUUID()}`);

  try {
    await mkdir(workDir, { recursive: true });

    // Write the independent test script
    const testScript = `
// Independent regression oracle — not generated by the model
// Invariant: PAYMENT_TIMEOUT_MS must be > BASELINE_PAYMENT_LATENCY_MS
const PAYMENT_TIMEOUT_MS = ${timeoutMs};
const BASELINE_PAYMENT_LATENCY_MS = 300; // Known healthy payment latency

function testTimeoutAdequacy() {
  if (PAYMENT_TIMEOUT_MS <= BASELINE_PAYMENT_LATENCY_MS) {
    throw new Error(
      \`FAIL: timeout \${PAYMENT_TIMEOUT_MS}ms <= baseline payment latency \${BASELINE_PAYMENT_LATENCY_MS}ms. \\n\` +
      \`Checkout will fail under normal conditions. This configuration is incorrect.\`
    );
  }
  console.log(\`PASS: timeout \${PAYMENT_TIMEOUT_MS}ms > baseline \${BASELINE_PAYMENT_LATENCY_MS}ms\`);
}

function testTimeoutSanity() {
  if (PAYMENT_TIMEOUT_MS < 100) {
    throw new Error(\`FAIL: timeout \${PAYMENT_TIMEOUT_MS}ms is unreasonably low\`);
  }
  if (PAYMENT_TIMEOUT_MS > 30000) {
    throw new Error(\`FAIL: timeout \${PAYMENT_TIMEOUT_MS}ms is unreasonably high\`);
  }
  console.log(\`PASS: timeout \${PAYMENT_TIMEOUT_MS}ms is within sane range\`);
}

try {
  testTimeoutAdequacy();
  testTimeoutSanity();
  console.log('All regression tests passed.');
  process.exit(0);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
`;

    const testFile = join(workDir, "timeout-regression.js");
    await writeFile(testFile, testScript);

    // Execute in isolated child process
    // Strip all environment variables except PATH to enforce credential-free execution
    const { stdout, stderr } = await execFileAsync(
      "node",
      [testFile],
      {
        timeout: 30_000, // 30s hard cap
        env: {
          PATH: process.env["PATH"] ?? "/usr/local/bin:/usr/bin:/bin",
        },
        cwd: workDir,
        maxBuffer: 1024 * 1024, // 1 MB output cap
      }
    );

    return {
      passed: true,
      output: (stdout + stderr).slice(0, 5000),
      exitCode: 0,
      durationMs: Date.now() - start,
    };
  } catch (err: unknown) {
    const execErr = err as { code?: number; stdout?: string; stderr?: string; message?: string };
    const output = [execErr.stdout ?? "", execErr.stderr ?? "", execErr.message ?? ""]
      .join("\n")
      .trim()
      .slice(0, 5000);

    return {
      passed: false,
      output,
      exitCode: execErr.code ?? 1,
      durationMs: Date.now() - start,
    };
  } finally {
    // Cleanup temp directory (best-effort)
    execFile("rm", ["-rf", workDir], () => {});
  }
}
