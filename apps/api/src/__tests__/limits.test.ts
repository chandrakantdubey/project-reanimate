/** Hosted-demo lab cap: signed-in users get 429 once the rolling 24h run budget is used. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomBytes, randomUUID } from "crypto";
import type { FastifyInstance } from "fastify";
import type { Pool } from "@reanimate/core";

process.env["DATABASE_URL"] = process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"] ?? "postgresql://reanimate:reanimate_local@localhost:5432/reanimate";
process.env["REANIMATE_API_SECRET"] = "test-secret-0123456789abcdef0123456789a";
process.env["ALERTMANAGER_WEBHOOK_SECRET"] = "test-alertmanager-secret-01234567";

describe("lab run cap", () => {
  let app: FastifyInstance;
  let pool: Pool;
  let seededRun: string;
  const operator = { email: `op-${randomBytes(4).toString("hex")}@test.local`, password: randomBytes(12).toString("hex") };
  const previousCap = process.env["LAB_MAX_RUNS_PER_DAY"];

  beforeAll(async () => {
    process.env["LAB_MAX_RUNS_PER_DAY"] = "1";
    delete process.env["PUBLIC_ORIGIN"]; // Origin check is covered in auth.test.ts
    const { buildServer } = await import("../server.js");
    const { runMigrations, upsertUser } = await import("@reanimate/core");
    const built = await buildServer();
    app = built.app;
    pool = built.pool;
    await runMigrations(pool);
    await upsertUser(pool, operator.email, "operator", operator.password);
    // One finished run in the last 24h uses up a budget of 1
    const r = await pool.query<{ id: string }>(
      `INSERT INTO lab_runs (environment, status, settings, started_at, expires_at, completed_at)
       VALUES ('demo', 'completed', '{}', now(), now(), now()) RETURNING id`
    );
    seededRun = r.rows[0]!.id;
    await app.ready();
  });
  afterAll(async () => {
    await pool.query("DELETE FROM lab_runs WHERE id = $1", [seededRun]);
    await pool.query("DELETE FROM users WHERE email = $1", [operator.email]);
    await app.close();
    await pool.end();
    if (previousCap === undefined) delete process.env["LAB_MAX_RUNS_PER_DAY"];
    else process.env["LAB_MAX_RUNS_PER_DAY"] = previousCap;
  });

  it("returns 429 to a signed-in operator once the daily budget is spent", async () => {
    const login = await app.inject({ method: "POST", url: "/v1/auth/login", payload: operator, remoteAddress: "10.200.0.1" });
    expect(login.statusCode).toBe(200);
    const cookie = String(login.headers["set-cookie"]).split(";")[0]!;
    const res = await app.inject({
      method: "POST",
      url: "/v1/lab/runs",
      headers: { cookie },
      payload: { scenario: "scenario_a", idempotencyKey: randomUUID() },
    });
    expect(res.statusCode).toBe(429);
    expect(JSON.parse(res.body).detail).toContain("1 runs per 24 hours");
    const active = await pool.query("SELECT 1 FROM lab_runs WHERE status = 'preparing' AND created_at > now() - interval '1 minute'");
    expect(active.rowCount).toBe(0);
  });
});
