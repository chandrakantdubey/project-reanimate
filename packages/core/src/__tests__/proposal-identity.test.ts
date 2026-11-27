import { describe, it, expect } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { createHash } from "crypto";
import { prIdempotencyKey, prHeadBranch } from "../incident/keys.js";

/**
 * Critical property: proposal identity (diff_hash + base_sha + policy_version)
 * must be immutable and deterministic.
 */

function computeDiffHash(diffContent: string): string {
  return createHash("sha256").update(diffContent).digest("hex");
}

describe("proposal identity invariants", () => {
  it("same diff content always produces the same diff hash", () => {
    const diff = `--- a/config.ts\n+++ b/config.ts\n-const TIMEOUT = 100;\n+const TIMEOUT = 800;`;
    expect(computeDiffHash(diff)).toBe(computeDiffHash(diff));
  });

  it("different diff content produces different diff hash", () => {
    const diff1 = `--- a/config.ts\n+++ b/config.ts\n-100\n+800`;
    const diff2 = `--- a/config.ts\n+++ b/config.ts\n-100\n+500`;
    expect(computeDiffHash(diff1)).not.toBe(computeDiffHash(diff2));
  });

  it("PR idempotency key is stable — same proposal always same key", () => {
    const repo = "reanimate/shop-workload";
    const baseRef = "main";
    const baseSha = "abc1234";
    const diffHash = "d".repeat(64);

    expect(prIdempotencyKey(repo, baseRef, baseSha, diffHash))
      .toBe(prIdempotencyKey(repo, baseRef, baseSha, diffHash));
  });

  it("changing any identity component changes the PR key", () => {
    const base = prIdempotencyKey("repo", "main", "sha1", "hash1".padEnd(64, "0"));
    expect(prIdempotencyKey("other-repo", "main", "sha1", "hash1".padEnd(64, "0"))).not.toBe(base);
    expect(prIdempotencyKey("repo", "feature", "sha1", "hash1".padEnd(64, "0"))).not.toBe(base);
    expect(prIdempotencyKey("repo", "main", "sha2", "hash1".padEnd(64, "0"))).not.toBe(base);
    expect(prIdempotencyKey("repo", "main", "sha1", "hash2".padEnd(64, "0"))).not.toBe(base);
  });

  it("PR head branch is derived from diff hash and starts with reanimate/", () => {
    const diffHash = "a".repeat(64);
    const branch = prHeadBranch(diffHash);
    expect(branch.startsWith("reanimate/patch-")).toBe(true);
    // Same diff → same branch (idempotent)
    expect(prHeadBranch(diffHash)).toBe(branch);
  });

  it("different diff hashes produce different head branches", () => {
    const b1 = prHeadBranch("a".repeat(64));
    const b2 = prHeadBranch("b".repeat(64));
    expect(b1).not.toBe(b2);
  });
});

describe("proposal identity — property-based", () => {
  test.prop([
    fc.string({ minLength: 1, maxLength: 1000 }),
    fc.integer({ min: 2, max: 10 }),
  ])("N identical diff hash computations always match", (content, n) => {
    const hashes = Array.from({ length: n }, () => computeDiffHash(content));
    expect(new Set(hashes).size).toBe(1);
  });

  test.prop([
    fc.string({ minLength: 1, maxLength: 100 }),
    fc.string({ minLength: 1, maxLength: 40 }),
    fc.string({ minLength: 1, maxLength: 40 }),
    fc.string({ minLength: 64, maxLength: 64 }),
  ])("PR idempotency key is always deterministic", (repo, baseRef, baseSha, diffHash) => {
    const k1 = prIdempotencyKey(repo, baseRef, baseSha, diffHash);
    const k2 = prIdempotencyKey(repo, baseRef, baseSha, diffHash);
    expect(k1).toBe(k2);
  });
});
