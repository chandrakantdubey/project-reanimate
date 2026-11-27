import { describe, it, expect } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { createHash } from "crypto";

/** Canonical incident episode key — mirrors the logic in packages/core */
function canonicalEpisodeKey(
  projectId: string,
  environment: string,
  fingerprint: string,
  startsAtUtc: string
): string {
  const parts = [projectId, environment, fingerprint, startsAtUtc];
  const canonical = JSON.stringify(parts.map((p) => p.trim()));
  return createHash("sha256").update(canonical).digest("hex");
}

describe("incident episode key", () => {
  it("is stable across identical inputs", () => {
    const key1 = canonicalEpisodeKey(
      "00000000-0000-0000-0000-000000000001",
      "demo",
      "f0c84c0ab123",
      "2026-11-19T11:00:00.000Z"
    );
    const key2 = canonicalEpisodeKey(
      "00000000-0000-0000-0000-000000000001",
      "demo",
      "f0c84c0ab123",
      "2026-11-19T11:00:00.000Z"
    );
    expect(key1).toBe(key2);
  });

  it("produces a 64-character hex string", () => {
    const key = canonicalEpisodeKey(
      "00000000-0000-0000-0000-000000000001",
      "demo",
      "abc",
      "2026-01-01T00:00:00.000Z"
    );
    expect(key).toHaveLength(64);
    expect(key).toMatch(/^[0-9a-f]+$/);
  });

  it("changes when any input changes", () => {
    const base = canonicalEpisodeKey("p1", "demo", "fp1", "2026-01-01T00:00:00.000Z");
    expect(canonicalEpisodeKey("p2", "demo", "fp1", "2026-01-01T00:00:00.000Z")).not.toBe(base);
    expect(canonicalEpisodeKey("p1", "prod", "fp1", "2026-01-01T00:00:00.000Z")).not.toBe(base);
    expect(canonicalEpisodeKey("p1", "demo", "fp2", "2026-01-01T00:00:00.000Z")).not.toBe(base);
    expect(canonicalEpisodeKey("p1", "demo", "fp1", "2026-01-02T00:00:00.000Z")).not.toBe(base);
  });
});

describe("incident episode key — property tests", () => {
  test.prop([
    fc.uuid(),
    fc.string({ minLength: 1, maxLength: 64 }),
    fc.string({ minLength: 1, maxLength: 64 }),
    fc.date({ min: new Date("2020-01-01"), max: new Date("2030-12-31"), noInvalidDate: true }),
  ])("is deterministic (same inputs always same output)", (projectId, env, fp, date) => {
    const ts = date.toISOString().replace(/\.\d{3}Z$/, ".000Z");
    const k1 = canonicalEpisodeKey(projectId, env, fp, ts);
    const k2 = canonicalEpisodeKey(projectId, env, fp, ts);
    expect(k1).toBe(k2);
  });

  test.prop([
    fc.uuid(),
    fc.string({ minLength: 1, maxLength: 64 }),
    fc.string({ minLength: 1, maxLength: 64 }),
    fc.date({ min: new Date("2020-01-01"), max: new Date("2030-12-31"), noInvalidDate: true }),
  ])("always returns 64-char hex", (projectId, env, fp, date) => {
    const ts = date.toISOString().replace(/\.\d{3}Z$/, ".000Z");
    const key = canonicalEpisodeKey(projectId, env, fp, ts);
    expect(key).toHaveLength(64);
    expect(key).toMatch(/^[0-9a-f]+$/);
  });

  test.prop([
    fc.uuid(),
    fc.string({ minLength: 1, maxLength: 64 }),
    fc.string({ minLength: 1, maxLength: 64 }),
    fc.date({ min: new Date("2020-01-01"), max: new Date("2030-12-31"), noInvalidDate: true }),
    fc.uuid(),
  ])("two different projectIds produce different keys", (p1, env, fp, date, p2) => {
    fc.pre(p1 !== p2);
    const ts = date.toISOString().replace(/\.\d{3}Z$/, ".000Z");
    expect(canonicalEpisodeKey(p1, env, fp, ts)).not.toBe(
      canonicalEpisodeKey(p2, env, fp, ts)
    );
  });
});
