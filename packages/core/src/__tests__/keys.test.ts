import { describe, it, expect } from "vitest";
import {
  incidentEpisodeKey,
  alertDeliveryKey,
  investigationJobKey,
  prIdempotencyKey,
  prHeadBranch,
} from "../incident/keys.js";

describe("incident keys", () => {
  it("episode key is deterministic", () => {
    const args = ["proj-1", "demo", "fp-abc", "2026-01-01T00:00:00.000Z"] as const;
    expect(incidentEpisodeKey(...args)).toBe(incidentEpisodeKey(...args));
  });

  it("episode key differs across environments", () => {
    const a = incidentEpisodeKey("p", "demo", "fp", "2026-01-01T00:00:00.000Z");
    const b = incidentEpisodeKey("p", "prod", "fp", "2026-01-01T00:00:00.000Z");
    expect(a).not.toBe(b);
  });

  it("delivery key distinguishes firing and resolved", () => {
    const ep = "episode-key";
    const firing = alertDeliveryKey(ep, "firing", null);
    const resolved = alertDeliveryKey(ep, "resolved", "2026-01-01T00:05:00.000Z");
    expect(firing).not.toBe(resolved);
  });

  it("delivery key distinguishes different endsAt for resolved", () => {
    const ep = "episode-key";
    const r1 = alertDeliveryKey(ep, "resolved", "2026-01-01T00:05:00.000Z");
    const r2 = alertDeliveryKey(ep, "resolved", "2026-01-01T00:10:00.000Z");
    expect(r1).not.toBe(r2);
  });

  it("same delivery (same inputs) yields same key — idempotent", () => {
    const ep = "episode-key";
    expect(alertDeliveryKey(ep, "firing", null)).toBe(
      alertDeliveryKey(ep, "firing", null)
    );
  });

  it("investigation job key is deterministic per incident+attempt", () => {
    expect(investigationJobKey("inc-1", 0)).toBe(investigationJobKey("inc-1", 0));
    expect(investigationJobKey("inc-1", 0)).not.toBe(investigationJobKey("inc-1", 1));
    expect(investigationJobKey("inc-1", 0)).not.toBe(investigationJobKey("inc-2", 0));
  });

  it("PR idempotency key is deterministic", () => {
    expect(prIdempotencyKey("repo", "main", "sha1", "diffhash")).toBe(
      prIdempotencyKey("repo", "main", "sha1", "diffhash")
    );
    expect(prIdempotencyKey("repo", "main", "sha1", "diffhash")).not.toBe(
      prIdempotencyKey("repo", "main", "sha1", "otherhash")
    );
  });

  it("PR head branch is deterministic and prefixed", () => {
    const branch = prHeadBranch("owner/repo", "main", "b".repeat(40), "a".repeat(64));
    expect(branch).toMatch(/^reanimate\/patch-[0-9a-f]{12}$/);
    expect(prHeadBranch("owner/repo", "main", "b".repeat(40), "a".repeat(64))).toBe(branch);
  });
});
