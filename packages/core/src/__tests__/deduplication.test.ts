import { describe, it, expect } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { incidentEpisodeKey, alertDeliveryKey } from "../incident/keys.js";

/**
 * Critical property: same alert episode delivered N times must produce
 * the same episode key (guaranteeing idempotent incident creation).
 */
describe("alert deduplication invariants", () => {
  it("10 identical alert deliveries produce the same episode key", () => {
    const projectId = "00000000-0000-0000-0000-000000000001";
    const env = "demo";
    const fingerprint = "f0c84c0ab123";
    const startsAt = "2026-11-27T08:00:00.000Z";

    const keys = Array.from({ length: 10 }, () =>
      incidentEpisodeKey(projectId, env, fingerprint, startsAt)
    );

    expect(new Set(keys).size).toBe(1);
  });

  it("10 identical firing deliveries produce the same delivery key", () => {
    const episodeKey = incidentEpisodeKey(
      "p1", "demo", "fp1", "2026-11-27T08:00:00.000Z"
    );
    const keys = Array.from({ length: 10 }, () =>
      alertDeliveryKey(episodeKey, "firing", null)
    );
    expect(new Set(keys).size).toBe(1);
  });

  it("firing and resolved have different delivery keys for same episode", () => {
    const episodeKey = incidentEpisodeKey(
      "p1", "demo", "fp1", "2026-11-27T08:00:00.000Z"
    );
    const firingKey = alertDeliveryKey(episodeKey, "firing", null);
    const resolvedKey = alertDeliveryKey(
      episodeKey, "resolved", "2026-11-27T08:05:00.000Z"
    );
    expect(firingKey).not.toBe(resolvedKey);
  });

  it("two different fingerprints produce different episode keys", () => {
    const projectId = "00000000-0000-0000-0000-000000000001";
    const keyA = incidentEpisodeKey(projectId, "demo", "fp-a", "2026-11-27T08:00:00.000Z");
    const keyB = incidentEpisodeKey(projectId, "demo", "fp-b", "2026-11-27T08:00:00.000Z");
    expect(keyA).not.toBe(keyB);
  });
});

describe("deduplication — property-based", () => {
  test.prop([
    fc.uuid(),
    fc.string({ minLength: 1, maxLength: 32 }),
    fc.string({ minLength: 1, maxLength: 32 }),
    fc.date({ min: new Date("2020-01-01"), max: new Date("2030-12-31"), noInvalidDate: true }),
    fc.integer({ min: 2, max: 20 }),
  ])("N identical deliveries produce exactly one unique episode key", (projectId, env, fp, date, n) => {
    const ts = date.toISOString().replace(/\.\d{3}Z$/, ".000Z");
    const keys = Array.from({ length: n }, () =>
      incidentEpisodeKey(projectId, env, fp, ts)
    );
    expect(new Set(keys).size).toBe(1);
  });

  test.prop([
    fc.string({ minLength: 1, maxLength: 32 }),
    fc.constantFrom("firing", "resolved" as const),
    fc.option(fc.date({ min: new Date("2020-01-01"), max: new Date("2030-12-31"), noInvalidDate: true })),
    fc.integer({ min: 2, max: 10 }),
  ])("N identical delivery-key computations are always equal", (episodeKey, status, endsAtDate, n) => {
    const endsAt = endsAtDate
      ? endsAtDate.toISOString().replace(/\.\d{3}Z$/, ".000Z")
      : null;
    const keys = Array.from({ length: n }, () =>
      alertDeliveryKey(episodeKey, status, endsAt)
    );
    expect(new Set(keys).size).toBe(1);
  });
});
