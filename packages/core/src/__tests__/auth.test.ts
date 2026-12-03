import { describe, it, expect } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { hashPassword, verifyPassword, roleAtLeast, hashToken, generatePassword, ROLES } from "../auth/index.js";

describe("password hashing", () => {
  it("verifies the right password and rejects a wrong one", async () => {
    const h = await hashPassword("correct horse battery");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("correct horse battery", h)).toBe(true);
    expect(await verifyPassword("correct horse batterY", h)).toBe(false);
  });

  it("salts: the same password hashes differently each time", async () => {
    const a = await hashPassword("same password here");
    const b = await hashPassword("same password here");
    expect(a).not.toBe(b);
  });

  it("rejects short passwords", async () => {
    await expect(hashPassword("short")).rejects.toThrow();
  });

  it("rejects malformed stored hashes without throwing", async () => {
    expect(await verifyPassword("anything long enough", "plaintext")).toBe(false);
    expect(await verifyPassword("anything long enough", "scrypt$$")).toBe(false);
  });

  it("generated passwords are long and URL-safe", () => {
    const p = generatePassword();
    expect(p).toMatch(/^[A-Za-z0-9_-]{24}$/);
  });
});

describe("tokens", () => {
  it("stores a SHA-256 hex digest, never the token", () => {
    expect(hashToken("abc")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken("abc")).not.toContain("abc");
  });
});

describe("role ordering — property", () => {
  const role = fc.constantFrom(...ROLES);

  test.prop([role])("every role satisfies itself and viewer", (r) => {
    expect(roleAtLeast(r, r)).toBe(true);
    expect(roleAtLeast(r, "viewer")).toBe(true);
  });

  test.prop([role, role])("ordering is total and antisymmetric", (a, b) => {
    expect(roleAtLeast(a, b) || roleAtLeast(b, a)).toBe(true);
    if (a !== b) expect(roleAtLeast(a, b) && roleAtLeast(b, a)).toBe(false);
  });

  test.prop([role, role, role])("ordering is transitive", (a, b, c) => {
    if (roleAtLeast(a, b) && roleAtLeast(b, c)) expect(roleAtLeast(a, c)).toBe(true);
  });

  it("only approver may approve", () => {
    expect(roleAtLeast("viewer", "approver")).toBe(false);
    expect(roleAtLeast("operator", "approver")).toBe(false);
    expect(roleAtLeast("approver", "approver")).toBe(true);
  });
});
