import { describe, it, expect } from "vitest";
import { runPolicyChecks, runVerification, type PatchAction } from "../verification/sandbox.js";
import { setConfigValue, unifiedDiff } from "../remediation/config-edit.js";

const PATH = "src/config/checkout.ts";
const deployed = "// Checkout service client settings\nconst PAYMENT_TIMEOUT_MS = 100;\nexport default { PAYMENT_TIMEOUT_MS };\n";
const restoredDiff = unifiedDiff(PATH, deployed, setConfigValue(deployed, "PAYMENT_TIMEOUT_MS", 100, 800));

const validAction: PatchAction = {
  type: "update_config",
  filePath: PATH,
  configKey: "PAYMENT_TIMEOUT_MS",
  expectedCurrentValue: "100",
  proposedValue: "800",
  baselineValue: "800",
  evidenceIds: ["00000000-0000-0000-0000-000000000001"],
  rationale: "Restore checkout payment timeout",
};

const failed = (action: PatchAction, rule: string, diff = restoredDiff) =>
  runPolicyChecks(action, diff).find((c) => c.rule === rule)?.passed === false;

describe("remediation policy", () => {
  it("accepts an evidence-backed restoration of the allowlisted key", () => {
    expect(runPolicyChecks(validAction, restoredDiff).every((c) => c.passed)).toBe(true);
  });

  it("rejects a non-allowlisted path (exact match, no suffix tricks)", () => {
    expect(failed({ ...validAction, filePath: "evil/src/config/checkout.ts" }, "allowlisted-file-path")).toBe(true);
  });

  it("rejects a diff that touches any other file", () => {
    const sneaky = restoredDiff + unifiedDiff("package.json", '{"a":1}\n', '{"a":2}\n');
    expect(failed(validAction, "diff-touches-only-allowlisted-file", sneaky)).toBe(true);
  });

  it("rejects a non-allowlisted key", () => {
    expect(failed({ ...validAction, configKey: "DB_PASSWORD" }, "allowlisted-config-key")).toBe(true);
  });

  it("rejects lowering the timeout", () => {
    expect(failed({ ...validAction, expectedCurrentValue: "800", proposedValue: "100" }, "proposal-is-restoration")).toBe(true);
  });

  it("rejects a value that is not the observed baseline", () => {
    expect(failed({ ...validAction, proposedValue: "5000" }, "proposed-value-equals-observed-baseline")).toBe(true);
  });

  it("rejects a proposal without evidence", () => {
    expect(failed({ ...validAction, evidenceIds: [] }, "evidence-supported")).toBe(true);
  });

  it("rejects a non-numeric value", () => {
    expect(failed({ ...validAction, proposedValue: "abc" }, "proposed-value-is-valid-timeout")).toBe(true);
  });
});

describe("verification oracle", { timeout: 30_000 }, () => {
  it("original value fails the oracle and the patched value passes", async () => {
    const r = await runVerification(validAction, "a".repeat(40), restoredDiff);
    expect(r.originalResult.passed).toBe(false);
    expect(r.originalResult.output).toContain("FAIL");
    expect(r.patchedResult.passed).toBe(true);
    expect(r.passed).toBe(true);
  });

  it("does not run tests when policy fails", async () => {
    const r = await runVerification({ ...validAction, expectedCurrentValue: "800", proposedValue: "50" }, "a".repeat(40), restoredDiff);
    expect(r.passed).toBe(false);
    expect(r.originalResult.output).toContain("Policy checks failed");
  });

  it("binds the verification to the exact diff bytes", async () => {
    const a = await runVerification(validAction, "a".repeat(40), restoredDiff);
    const b = await runVerification(validAction, "a".repeat(40), restoredDiff + " ");
    expect(a.diffHash).not.toBe(b.diffHash);
  });
});
