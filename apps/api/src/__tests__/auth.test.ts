/**
 * Hosted-demo access control (M7):
 * - route policy table (pure)
 * - login → session cookie → /v1/auth/me → logout
 * - 401 anonymous, 403 role too low, 403 cross-origin cookie mutation
 * - 429 after repeated failed logins from one IP
 * - replay stays public
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomBytes } from "crypto";
import type { FastifyInstance } from "fastify";
import { requiredRole, parseCookies, SESSION_COOKIE } from "../plugins/auth.js";
import { throttleKey } from "@reanimate/core";

describe("route policy", () => {
  it("keeps replay and auth endpoints public", () => {
    expect(requiredRole("GET", "/v1/replay/incidents/scenario-a")).toBe("public");
    expect(requiredRole("POST", "/v1/auth/login")).toBe("public");
    expect(requiredRole("GET", "/v1/auth/me")).toBe("public");
  });
  it("lets operators drive the lab and investigations but reserves approval for approvers", () => {
    expect(requiredRole("POST", "/v1/lab/runs")).toBe("operator");
    expect(requiredRole("POST", "/v1/lab/runs/abc/reset")).toBe("operator");
    expect(requiredRole("POST", "/v1/incidents/abc/investigations")).toBe("operator");
    expect(requiredRole("POST", "/v1/proposals/abc/approve")).toBe("approver");
    expect(requiredRole("POST", "/v1/proposals/abc/pull-request")).toBe("approver");
  });
  it("fails closed for unlisted routes", () => {
    expect(requiredRole("GET", "/v1/something-new")).toBe("viewer");
    expect(requiredRole("POST", "/v1/something-new")).toBe("approver");
    expect(requiredRole("DELETE", "/v1/incidents/abc")).toBe("approver");
  });
  it("parses cookies without trusting order or spacing", () => {
    expect(parseCookies(`a=1; ${SESSION_COOKIE}=tok%3D; b=2`)[SESSION_COOKIE]).toBe("tok=");
    expect(parseCookies(undefined)).toEqual({});
    expect(parseCookies(`${SESSION_COOKIE}=%`)[SESSION_COOKIE]).toBe("%");
  });
  it("throttles IPv6 clients per /64 and IPv4 per address", () => {
    expect(throttleKey("203.0.113.9")).toBe("203.0.113.9");
    expect(throttleKey("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(throttleKey("2001:db8:1:2:aaaa::1")).toBe("2001:db8:1:2::/64");
    expect(throttleKey("2001:db8:1:2:ffff:ffff:ffff:ffff")).toBe("2001:db8:1:2::/64");
    expect(throttleKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
  });
});

const ORIGIN = "https://demo.example";
process.env["DATABASE_URL"] = process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"] ?? "postgresql://reanimate:reanimate_local@localhost:5432/reanimate";
process.env["REANIMATE_API_SECRET"] = "test-secret-0123456789abcdef0123456789a";
process.env["ALERTMANAGER_WEBHOOK_SECRET"] = "test-alertmanager-secret-01234567";
process.env["PUBLIC_ORIGIN"] = ORIGIN;

describe("sessions and roles", () => {
  let app: FastifyInstance;
  let pool: import("@reanimate/core").Pool;
  const suffix = randomBytes(4).toString("hex");
  const viewer = { email: `viewer-${suffix}@test.local`, password: `pw-${suffix}-viewer` };
  const approver = { email: `approver-${suffix}@test.local`, password: `pw-${suffix}-approver` };
  const ip = () => `10.${randomBytes(1)[0]}.${randomBytes(1)[0]}.${randomBytes(1)[0]}`;

  async function login(email: string, password: string, remoteAddress = ip()) {
    return app.inject({ method: "POST", url: "/v1/auth/login", remoteAddress, headers: { origin: ORIGIN }, payload: { email, password } });
  }
  function sessionCookie(setCookie: string | string[] | undefined): string {
    const raw = Array.isArray(setCookie) ? setCookie[0]! : setCookie!;
    return raw.split(";")[0]!;
  }

  beforeAll(async () => {
    const { buildServer } = await import("../server.js");
    const { runMigrations, upsertUser } = await import("@reanimate/core");
    const result = await buildServer();
    app = result.app;
    pool = result.pool;
    await runMigrations(result.pool);
    await upsertUser(result.pool, viewer.email, "viewer", viewer.password);
    await upsertUser(result.pool, approver.email, "approver", approver.password);
    await app.ready();
  });
  afterAll(async () => {
    await pool.query("DELETE FROM users WHERE email = ANY($1)", [[viewer.email, approver.email]]);
    await app.close();
    await pool.end();
  });

  it("anonymous callers get 401 on private routes but can read replay", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/incidents" })).statusCode).toBe(401);
    const replay = await app.inject({ method: "GET", url: "/v1/replay/incidents/does-not-exist" });
    expect(replay.statusCode).not.toBe(401);
    const me = await app.inject({ method: "GET", url: "/v1/auth/me" });
    expect(JSON.parse(me.body)).toEqual({ user: null });
  });

  it("wrong password gives the same 401 as an unknown email", async () => {
    const a = await login(viewer.email, "wrong");
    const b = await login(`nobody-${suffix}@test.local`, "wrong");
    expect(a.statusCode).toBe(401);
    expect(b.statusCode).toBe(401);
    expect(JSON.parse(a.body).detail).toBe(JSON.parse(b.body).detail);
  });

  it("login sets an HttpOnly, SameSite=Lax, Secure session cookie and logout clears it", async () => {
    const res = await login(approver.email, approver.password);
    expect(res.statusCode).toBe(200);
    const header = String(res.headers["set-cookie"]);
    expect(header).toContain(`${SESSION_COOKIE}=`);
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain("Secure");
    const cookie = sessionCookie(res.headers["set-cookie"]);

    const me = await app.inject({ method: "GET", url: "/v1/auth/me", headers: { cookie } });
    expect(JSON.parse(me.body)).toEqual({ user: { email: approver.email, role: "approver" } });
    expect((await app.inject({ method: "GET", url: "/v1/incidents", headers: { cookie } })).statusCode).toBe(200);

    await app.inject({ method: "POST", url: "/v1/auth/logout", headers: { cookie, origin: ORIGIN } });
    expect((await app.inject({ method: "GET", url: "/v1/incidents", headers: { cookie } })).statusCode).toBe(401);
  });

  it("a viewer can read but gets 403 on operator and approver actions", async () => {
    const cookie = sessionCookie((await login(viewer.email, viewer.password)).headers["set-cookie"]);
    expect((await app.inject({ method: "GET", url: "/v1/incidents", headers: { cookie } })).statusCode).toBe(200);
    const lab = await app.inject({ method: "POST", url: "/v1/lab/runs", headers: { cookie, origin: ORIGIN }, payload: {} });
    expect(lab.statusCode).toBe(403);
    const approve = await app.inject({
      method: "POST",
      url: "/v1/proposals/00000000-0000-0000-0000-000000000000/approve",
      headers: { cookie, origin: ORIGIN },
      payload: {},
    });
    expect(approve.statusCode).toBe(403);
  });

  it("rejects cookie-authenticated mutations from another origin", async () => {
    const cookie = sessionCookie((await login(approver.email, approver.password)).headers["set-cookie"]);
    const res = await app.inject({
      method: "POST",
      url: "/v1/proposals/00000000-0000-0000-0000-000000000000/reject",
      headers: { cookie, origin: "https://evil.example" },
      payload: { proposalVersion: 1, reason: "x" },
    });
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).detail).toContain("Cross-origin");
    const noOrigin = await app.inject({
      method: "POST",
      url: "/v1/proposals/00000000-0000-0000-0000-000000000000/reject",
      headers: { cookie },
      payload: { proposalVersion: 1, reason: "x" },
    });
    expect(noOrigin.statusCode).toBe(403);
  });

  it("rejects a cross-site login (login CSRF) and a malformed cookie is a 401, not a 500", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/auth/login",
      remoteAddress: ip(),
      headers: { origin: "https://evil.example" },
      payload: viewer,
    });
    expect(res.statusCode).toBe(403);
    expect(res.headers["set-cookie"]).toBeUndefined();
    const bad = await app.inject({ method: "GET", url: "/v1/incidents", headers: { cookie: `${SESSION_COOKIE}=%E0%A4%A` } });
    expect(bad.statusCode).toBe(401);
  });

  it("a forged session cookie is treated as anonymous", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/incidents", headers: { cookie: `${SESSION_COOKIE}=${randomBytes(32).toString("hex")}` } });
    expect(res.statusCode).toBe(401);
  });

  it("throttles an IP after 10 failed logins, even with the right password", async () => {
    const addr = ip();
    for (let i = 0; i < 10; i++) expect((await login(viewer.email, "wrong", addr)).statusCode).toBe(401);
    expect((await login(viewer.email, viewer.password, addr)).statusCode).toBe(429);
    expect((await login(viewer.email, viewer.password)).statusCode).toBe(200);
  });
});
