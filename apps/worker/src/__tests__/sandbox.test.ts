import { describe, it, expect } from "vitest";
import {
  runPolicyChecks,
  materializeDiff,
  runVerification,
  type PatchAction,
} from "../verification/sandbox.js";

const validAction: PatchAction = {
  type: "update_config",
  filePath: "src/config/checkout.ts",
  configKey: "PAYMENT_TIMEOUT_MS",
  expectedCurrentValue: "100",
  proposedValue: "800",
  evidenceIds: ["00000000-0000-0000-0000-000000000001"],
  rationale: "Restore checkout payment timeout from 100ms to 800ms",
};

describe("sandbox policy checks", () => {
  it("valid restoration passes all policy checks", () => {
    const checks = runPolicyChecks(validAction);
    expect(checks.every((c) => c.passed)).toBe(true);
    expect(checks.length).toBeGreaterThanOrEqual(5);
  });

  it("non-allowlisted file path fails policy", () => {
    const checks = runPolicyChecks({
      ...validAction,
      filePath: "src/database/schema.ts",
    });
    const pathCheck = checks.find((c) => c.rule === "allowlisted-file-path");
    expect(pathCheck?.passed).toBe(false);
  });

  it("non-allowlisted config key fails policy", () => {
    const checks = runPolicyChecks({
      ...validAction,
      configKey: "DB_PASSWORD",
    });
    const keyCheck = checks.find((c) => c.rule === "allowlisted-config-key");
    expect(keyCheck?.passed).toBe(false);
  });

  it("reducing timeout (not restoration) fails policy", () => {
    const checks = runPolicyChecks({
      ...validAction,
      expectedCurrentValue: "800",
      proposedValue: "100", // Reduction, not restoration
    });
    const restorationCheck = checks.find((c) => c.rule === "proposal-is-restoration");
    expect(restorationCheck?.passed).toBe(false);
  });

  it("missing evidence IDs fails policy", () => {
    const checks = runPolicyChecks({
      ...validAction,
      evidenceIds: [],
    });
    const evidenceCheck = checks.find((c) => c.rule === "evidence-supported");
    expect(evidenceCheck?.passed).toBe(false);
  });

  it("non-integer timeout value fails policy", () => {
    const checks = runPolicyChecks({
      ...validAction,
      proposedValue: "not-a-number",
    });
    const valueCheck = checks.find((c) => c.rule === "proposed-value-is-valid-timeout");
    expect(valueCheck?.passed).toBe(false);
  });
});

describe("diff materialization", () => {
  it("produces a unified diff with correct before/after", () => {
    const diff = materializeDiff(validAction);
    expect(diff).toContain("--- a/src/config/checkout.ts");
    expect(diff).toContain("+++ b/src/config/checkout.ts");
    expect(diff).toContain("-const PAYMENT_TIMEOUT_MS = 100;");
    expect(diff).toContain("+const PAYMENT_TIMEOUT_MS = 800;");
  });

  it("diff hash is deterministic", () => {
    const diff1 = materializeDiff(validAction);
    const diff2 = materializeDiff(validAction);
    expect(diff1).toBe(diff2);
  });

  it("different values produce different diffs", () => {
    const diff1 = materializeDiff({ ...validAction, proposedValue: "800" });
    const diff2 = materializeDiff({ ...validAction, proposedValue: "500" });
    expect(diff1).not.toBe(diff2);
  });
});

describe("verification oracle — integration", { timeout: 30000 }, () => {
  it("original revision (100ms) fails the regression test", async () => {
    const result = await runVerification(
      { ...validAction, expectedCurrentValue: "100", proposedValue: "800" },
      "abc1234"
    );
    expect(result.originalResult.passed).toBe(false);
    expect(result.originalResult.output).toContain("FAIL");
    expect(result.originalResult.exitCode).not.toBe(0);
  });

  it("patched revision (800ms) passes the regression test", async () => {
    const result = await runVerification(
      { ...validAction, expectedCurrentValue: "100", proposedValue: "800" },
      "abc1234"
    );
    expect(result.patchedResult.passed).toBe(true);
    expect(result.patchedResult.exitCode).toBe(0);
  });

  it("verification passes only when original fails and patched passes", async () => {
    const result = await runVerification(
      { ...validAction, expectedCurrentValue: "100", proposedValue: "800" },
      "abc1234"
    );
    expect(result.passed).toBe(true);
    expect(result.policyChecks.every((c) => c.passed)).toBe(true);
  });

  it("dangerous patch (reducing to 50ms) fails policy before verification", async () => {
    const result = await runVerification(
      { ...validAction, expectedCurrentValue: "800", proposedValue: "50" },
      "abc1234"
    );
    // Should fail policy (is-restoration check) before even running tests
    expect(result.passed).toBe(false);
    const failedChecks = result.policyChecks.filter((c) => !c.passed);
    expect(failedChecks.length).toBeGreaterThan(0);
  });
});
