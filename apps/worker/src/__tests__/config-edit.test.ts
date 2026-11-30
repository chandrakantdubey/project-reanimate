import { describe, it, expect } from "vitest";
import { fc, test } from "@fast-check/vitest";
import {
  readConfigValue,
  setConfigValue,
  unifiedDiff,
  diffHash,
  filesInDiff,
} from "../remediation/config-edit.js";

const file = (v: number) =>
  `// Checkout service client settings\nconst PAYMENT_TIMEOUT_MS = ${v};\nexport default { PAYMENT_TIMEOUT_MS };\n`;

describe("config edit", () => {
  it("reads the value", () => {
    expect(readConfigValue(file(100), "PAYMENT_TIMEOUT_MS")).toBe(100);
  });

  it("refuses ambiguous files (key defined twice)", () => {
    expect(() => readConfigValue(file(100) + "const PAYMENT_TIMEOUT_MS = 5;\n", "PAYMENT_TIMEOUT_MS")).toThrow();
  });

  it("refuses to edit when the base has drifted", () => {
    expect(() => setConfigValue(file(250), "PAYMENT_TIMEOUT_MS", 100, 800)).toThrow(/drifted/);
  });

  it("changes only the value", () => {
    expect(setConfigValue(file(100), "PAYMENT_TIMEOUT_MS", 100, 800)).toBe(file(800));
  });

  it("produces a one-line unified diff for the allowlisted file", () => {
    const d = unifiedDiff("src/config/checkout.ts", file(100), file(800));
    expect(d).toContain("-const PAYMENT_TIMEOUT_MS = 100;");
    expect(d).toContain("+const PAYMENT_TIMEOUT_MS = 800;");
    expect(filesInDiff(d)).toEqual(["src/config/checkout.ts"]);
  });

  it("hunk header matches git for a 3-line file with trailing newline", () => {
    // git diff output for this change is "@@ -1,3 +1,3 @@" (verified against reanimate-shop-workload#2)
    expect(unifiedDiff("src/config/checkout.ts", file(100), file(800))).toContain("@@ -1,3 +1,3 @@");
  });

  it("returns an empty diff when nothing changes", () => {
    expect(unifiedDiff("x", file(800), file(800))).toBe("");
  });

  it("rejects invalid keys (no regex injection)", () => {
    expect(() => readConfigValue(file(1), "A.*")).toThrow();
  });
});

describe("diff identity — property", () => {
  test.prop([fc.integer({ min: 1, max: 30000 }), fc.integer({ min: 1, max: 30000 })])(
    "same inputs always give the same diff hash",
    (from, to) => {
      fc.pre(from !== to);
      const d1 = unifiedDiff("src/config/checkout.ts", file(from), setConfigValue(file(from), "PAYMENT_TIMEOUT_MS", from, to));
      const d2 = unifiedDiff("src/config/checkout.ts", file(from), setConfigValue(file(from), "PAYMENT_TIMEOUT_MS", from, to));
      expect(diffHash(d1)).toBe(diffHash(d2));
      expect(readConfigValue(setConfigValue(file(from), "PAYMENT_TIMEOUT_MS", from, to), "PAYMENT_TIMEOUT_MS")).toBe(to);
    }
  );
});
