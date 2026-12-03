import { describe, it, expect } from "vitest";
import { evidenceExcerpt, maskSecrets } from "../llm/excerpt.js";
import { validateHypothesisResponse } from "../llm/adapter.js";

describe("evidence excerpts for the model", () => {
  it("downsamples a metric series to relative offsets", () => {
    const values = Array.from({ length: 40 }, (_, i) => [1000 + i * 15, String(i < 20 ? 0.3 : 0.1)] as [number, string]);
    const out = evidenceExcerpt("metric", [{ labels: { status: "504", job: "x" }, values }])!;
    expect(out).toMatch(/^\{status=504\} \+0s=0\.3/);
    expect(out).toContain("+585s=0.1");
    expect(out.split(" ").length).toBeLessThanOrEqual(10);
    expect(out).not.toContain("job=");
  });
  it("puts errors first, de-duplicates and caps log lines", () => {
    const lines = [
      ...Array.from({ length: 30 }, (_, i) => ({ timestamp: "2026-12-03T11:09:0" + (i % 10) + "Z", level: "info", message: `order ${i} ok` })),
      { timestamp: "2026-12-03T11:09:30Z", level: "error", message: "payment call aborted after 100 ms" },
    ];
    const out = evidenceExcerpt("log", { lines })!.split("\n");
    expect(out[0]).toContain("error payment call aborted after 100 ms");
    expect(out.length).toBe(2); // "order # ok" collapses to one line
  });
  it("lists failing spans first, then the slowest", () => {
    const out = evidenceExcerpt("trace", {
      spans: [
        { serviceName: "payment", operationName: "POST /process", durationMs: 310, status: "ok" },
        { serviceName: "checkout", operationName: "POST /checkout", durationMs: 101, status: "error", attributes: { "http.status_code": "504" } },
      ],
    })!.split("\n");
    expect(out[0]).toBe("checkout POST /checkout 101ms error http=504");
  });
  it("masks credentials", () => {
    expect(maskSecrets("Authorization: Bearer abcdefghijklmnop")).not.toContain("abcdefghijklmnop");
    expect(maskSecrets("password=hunter2 token: x1y2z3")).toBe("password=[masked] token: [masked]");
    expect(maskSecrets("key ghp_" + "a".repeat(36))).toBe("key [masked]");
  });
  it("returns nothing for gaps and empty content", () => {
    expect(evidenceExcerpt("gap", {})).toBeUndefined();
    expect(evidenceExcerpt("log", { lines: [] })).toBeUndefined();
  });
});

describe("analysis citations", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  const base = {
    outcome: "hypotheses",
    hypotheses: [{ summary: "s", confidence: "high", supportingEvidenceIds: [id], contradictingEvidenceIds: [], alternatives: [], validationPlan: [] }],
  };
  it("accepts a timeline and ruled-out list that cite real evidence", () => {
    const r = validateHypothesisResponse(
      { ...base, analysis: { timeline: [{ at: "11:09:00 UTC", event: "504s begin", evidenceIds: [id] }], ruledOut: [{ cause: "deploy", reason: "none", evidenceIds: [id] }] } },
      new Set([id])
    );
    expect(r.analysis?.timeline).toHaveLength(1);
  });
  it("rejects an analysis that cites an unknown evidence ID", () => {
    expect(() =>
      validateHypothesisResponse(
        { ...base, analysis: { timeline: [], ruledOut: [{ cause: "x", reason: "y", evidenceIds: ["00000000-0000-4000-8000-00000000dead"] }] } },
        new Set([id])
      )
    ).toThrow(/non-existent evidence ID/);
  });
});
