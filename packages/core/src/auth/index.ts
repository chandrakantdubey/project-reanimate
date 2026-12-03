/**
 * Accounts and sessions for the hosted product (M7).
 *
 * - Passwords: scrypt (N=16384, r=8, p=1), 16-byte random salt, 64-byte key,
 *   stored as "scrypt$<salt b64>$<key b64>", compared with timingSafeEqual.
 * - Sessions: 32 random bytes (base64url) in the cookie; only SHA-256 of it is stored.
 * - Login throttling: failed attempts per IP in a sliding window.
 */
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "crypto";
import { promisify } from "util";
import type { Pool } from "../db/index.js";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, keylen: number, opts: object) => Promise<Buffer>;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEYLEN = 64;

export const ROLES = ["viewer", "operator", "approver"] as const;
export type Role = (typeof ROLES)[number];

/** True if `have` is at least `need` (viewer < operator < approver) */
export function roleAtLeast(have: Role, need: Role): boolean {
  return ROLES.indexOf(have) >= ROLES.indexOf(need);
}

export async function hashPassword(password: string): Promise<string> {
  if (password.length < 12) throw new Error("Password must be at least 12 characters");
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, KEYLEN, SCRYPT);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltB64, keyB64] = stored.split("$");
  if (scheme !== "scrypt" || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, "base64");
  const actual = await scrypt(password, Buffer.from(saltB64, "base64"), expected.length, SCRYPT);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** A hash to verify against when the email is unknown, so timing does not reveal accounts */
let dummyHash: Promise<string> | null = null;
function dummy(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(24).toString("base64"));
  return dummyHash;
}

export function generatePassword(): string {
  return randomBytes(18).toString("base64url"); // 24 chars, ~144 bits
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface SessionUser {
  id: string;
  email: string;
  role: Role;
}

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Verify credentials; returns the user or null. Same work whether or not the email exists. */
export async function authenticate(pool: Pool, email: string, password: string): Promise<SessionUser | null> {
  const r = await pool.query<{ id: string; email: string; role: Role; password_hash: string }>(
    "SELECT id, email, role, password_hash FROM users WHERE email = $1",
    [email.trim().toLowerCase()]
  );
  const row = r.rows[0];
  const ok = await verifyPassword(password, row?.password_hash ?? (await dummy()));
  return row && ok ? { id: row.id, email: row.email, role: row.role } : null;
}

export async function createSession(pool: Pool, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await pool.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)", [
    hashToken(token),
    userId,
    expiresAt,
  ]);
  return { token, expiresAt };
}

export async function resolveSession(pool: Pool, token: string): Promise<SessionUser | null> {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return null;
  const r = await pool.query<SessionUser>(
    `SELECT u.id, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)]
  );
  return r.rows[0] ?? null;
}

export async function deleteSession(pool: Pool, token: string): Promise<void> {
  await pool.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
}

export const LOGIN_WINDOW_MINUTES = 15;
export const LOGIN_MAX_FAILURES = 10;

export async function tooManyFailures(pool: Pool, ip: string): Promise<boolean> {
  const r = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM login_attempts WHERE ip = $1 AND at > now() - make_interval(mins => $2)`,
    [ip, LOGIN_WINDOW_MINUTES]
  );
  return (r.rows[0]?.n ?? 0) >= LOGIN_MAX_FAILURES;
}

export async function recordFailure(pool: Pool, ip: string): Promise<void> {
  await pool.query("INSERT INTO login_attempts (ip) VALUES ($1)", [ip]);
  await pool.query("DELETE FROM login_attempts WHERE at < now() - interval '1 day'");
}

export async function clearFailures(pool: Pool, ip: string): Promise<void> {
  await pool.query("DELETE FROM login_attempts WHERE ip = $1", [ip]);
}

export async function upsertUser(pool: Pool, email: string, role: Role, password: string): Promise<void> {
  if (!ROLES.includes(role)) throw new Error(`Unknown role ${role}`);
  await pool.query(
    `INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = EXCLUDED.role`,
    [email.trim().toLowerCase(), await hashPassword(password), role]
  );
  // Changing a password or role ends existing sessions
  await pool.query("DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = $1)", [
    email.trim().toLowerCase(),
  ]);
}
