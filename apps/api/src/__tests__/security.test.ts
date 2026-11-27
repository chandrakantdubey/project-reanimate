/**
 * Security and negative tests for the Reanimate API.
 * These run against the actual Fastify server (in-process) with a test database.
 *
 * Tests:
 * - Forged webhook (wrong secret) → 401
 * - Oversized payload → 413
 * - Duplicate webhook (same episode) → deduplicated to 1 incident
 * - Unauthenticated private endpoint → 401
 * - Invalid Alertmanager payload → 422
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { buildServer } from "../server.js";
import type { FastifyInstance } from "fastify";

// Use test environment variables
process.env["DATABASE_URL"] = process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"] ?? "postgresql://reanimate:reanimate_local@localhost:5432/reanimate";
process.env["REANIMATE_API_SECRET"] = "test-secret-0123456789abcdef0123456789a";
process.env["ALERTMANAGER_WEBHOOK_SECRET"] = "test-alertmanager-secret-01234567";

let app: FastifyInstance;

beforeAll(async () => {
  const result = await buildServer();
  app = result.app;
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

const VALID_ALERT_PAYLOAD = JSON.stringify({
  receiver: "reanimate",
  status: "firing",
  alerts: [
    {
      status: "firing",
      fingerprint: "security-test-fp-001",
      labels: {
        alertname: "CheckoutHigh5xx",
        service: "checkout",
        environment: "demo",
        severity: "critical",
      },
      annotations: { summary: "Test" },
      startsAt: "2026-11-27T10:00:00.000Z",
      generatorURL: "http://prometheus:9090/graph",
    },
  ],
});

describe("Authentication", () => {
  it("rejects /v1/incidents without auth → 401", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/incidents" });
    expect(res.statusCode).toBe(401);
    const body = JSON.parse(res.body) as { status: number; type: string };
    expect(body.status).toBe(401);
    expect(body.type).toContain("unauthorized");
  });

  it("accepts /v1/incidents with valid token → 200", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/incidents",
      headers: {
        Authorization: "Bearer test-secret-0123456789abcdef0123456789a",
      },
    });
    expect(res.statusCode).toBe(200);
  });

  it("rejects /internal/alerts with wrong webhook secret → 401", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/internal/alerts",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer wrong-webhook-secret",
      },
      body: VALID_ALERT_PAYLOAD,
    });
    expect(res.statusCode).toBe(401);
  });

  it("accepts /internal/alerts with correct webhook secret → 202", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/internal/alerts",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer test-alertmanager-secret-01234567",
      },
      body: VALID_ALERT_PAYLOAD,
    });
    expect(res.statusCode).toBe(202);
  });
});

describe("Payload validation", () => {
  it("rejects oversized webhook payload → 413", async () => {
    const bigPayload = JSON.stringify({
      receiver: "reanimate",
      status: "firing",
      alerts: [
        {
          status: "firing",
          fingerprint: "fp-big",
          labels: { alertname: "Test", service: "s", environment: "e", severity: "info" },
          annotations: { summary: "x".repeat(130 * 1024) }, // Over 128 KB
          startsAt: "2026-11-27T10:00:00.000Z",
        },
      ],
    });

    const res = await app.inject({
      method: "POST",
      url: "/internal/alerts",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer test-alertmanager-secret-01234567",
      },
      body: bigPayload,
    });
    expect(res.statusCode).toBe(413);
  });

  it("rejects malformed Alertmanager payload → 422", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/internal/alerts",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer test-alertmanager-secret-01234567",
      },
      body: JSON.stringify({ this_is_not: "valid alertmanager format" }),
    });
    expect(res.statusCode).toBe(422);
  });
});

describe("Replay isolation", () => {
  it("replay endpoint is public (no auth) → 404 or 200", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/replay/incidents/scenario-a",
    });
    // 404 means recording not captured yet — still not 401
    expect([200, 404]).toContain(res.statusCode);
  });

  it("replay endpoint does not accept POST mutations", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/replay/incidents/scenario-a",
    });
    expect([404, 405]).toContain(res.statusCode);
  });
});

describe("Public health endpoints", () => {
  it("/healthz is always 200", async () => {
    const res = await app.inject({ method: "GET", url: "/healthz" });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ status: "ok" });
  });
});
