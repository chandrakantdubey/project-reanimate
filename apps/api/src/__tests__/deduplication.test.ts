/**
 * Critical property test: 10 identical webhook deliveries must produce
 * exactly 1 incident (REQ-D07, testing rule).
 *
 * Runs against the actual Fastify instance with real PostgreSQL.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { buildServer } from "../server.js";
import type { FastifyInstance } from "fastify";
import type { Pool } from "@reanimate/core";

process.env["DATABASE_URL"] =
  process.env["TEST_DATABASE_URL"] ??
  process.env["DATABASE_URL"] ??
  "postgresql://reanimate:reanimate_local@localhost:5432/reanimate";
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

const DEDUP_FINGERPRINT = `dedup-test-${Date.now()}`;

const makeAlert = (fingerprint = DEDUP_FINGERPRINT) =>
  JSON.stringify({
    receiver: "reanimate",
    status: "firing",
    alerts: [
      {
        status: "firing",
        fingerprint,
        labels: {
          alertname: "CheckoutHigh5xx",
          service: "checkout",
          environment: "demo",
          severity: "critical",
        },
        annotations: { summary: "Dedup test" },
        startsAt: "2026-11-27T09:00:00.000Z",
        generatorURL: "http://prometheus:9090/graph",
      },
    ],
  });

describe("Alert deduplication — integration", () => {
  it("10 identical webhook deliveries create exactly 1 incident", async () => {
    const fp = `dedup-${Date.now()}`;
    const payload = makeAlert(fp);

    // Send 10 identical deliveries
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        app.inject({
          method: "POST",
          url: "/internal/alerts",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer test-alertmanager-secret-01234567",
          },
          body: payload,
        })
      )
    );

    // All should return 202
    for (const res of results) {
      expect(res.statusCode).toBe(202);
    }

    // Extract all returned incident IDs
    const incidentIds = results.map((res) => {
      const body = JSON.parse(res.body) as {
        results: Array<{ incidentId: string; fingerprint: string }>;
      };
      return body.results[0]?.incidentId;
    });

    // All 10 deliveries must reference the SAME incident ID
    const uniqueIds = new Set(incidentIds.filter(Boolean));
    expect(uniqueIds.size).toBe(1);
  });

  it("a repeated delivery after the investigation started does not queue another investigation", async () => {
    // Regression: Alertmanager repeats firing alerts every repeat_interval. Ingest used to
    // compute "next attempt" from existing investigations and queued a duplicate.
    const fp = `dedup-repeat-${Date.now()}`;
    const payload = makeAlert(fp);
    const headers = {
      "Content-Type": "application/json",
      Authorization: "Bearer test-alertmanager-secret-01234567",
    };
    const first = await app.inject({ method: "POST", url: "/internal/alerts", headers, body: payload });
    const incidentId = (JSON.parse(first.body) as { results: Array<{ incidentId: string }> }).results[0]!.incidentId;

    const pool = (app as unknown as { db: Pool }).db;
    await pool.query("INSERT INTO investigations (incident_id, state, attempt) VALUES ($1, 'analyzing', 0)", [incidentId]);

    const repeat = await app.inject({ method: "POST", url: "/internal/alerts", headers, body: payload });
    expect(repeat.statusCode).toBe(202);
    expect((JSON.parse(repeat.body) as { results: Array<{ newJob: boolean }> }).results[0]!.newJob).toBe(false);

    const jobs = await pool.query(
      "SELECT count(*)::int AS n FROM outbox WHERE event_type = 'investigation.enqueue' AND entity_id = $1",
      [incidentId]
    );
    expect(jobs.rows[0].n).toBe(1);
  });

  it("resolved alert does not create a new incident", async () => {
    const fp = `dedup-resolved-${Date.now()}`;
    const firingPayload = JSON.stringify({
      receiver: "reanimate",
      status: "firing",
      alerts: [
        {
          status: "firing",
          fingerprint: fp,
          labels: { alertname: "Test", service: "checkout", environment: "demo", severity: "info" },
          annotations: {},
          startsAt: "2026-11-27T09:30:00.000Z",
        },
      ],
    });

    const resolvedPayload = JSON.stringify({
      receiver: "reanimate",
      status: "resolved",
      alerts: [
        {
          status: "resolved",
          fingerprint: fp,
          labels: { alertname: "Test", service: "checkout", environment: "demo", severity: "info" },
          annotations: {},
          startsAt: "2026-11-27T09:30:00.000Z",
          endsAt: "2026-11-27T09:35:00.000Z",
        },
      ],
    });

    const headers = {
      "Content-Type": "application/json",
      Authorization: "Bearer test-alertmanager-secret-01234567",
    };

    const r1 = await app.inject({ method: "POST", url: "/internal/alerts", headers, body: firingPayload });
    expect(r1.statusCode).toBe(202);
    const id1 = (JSON.parse(r1.body) as { results: Array<{ incidentId: string }> }).results[0]?.incidentId;

    const r2 = await app.inject({ method: "POST", url: "/internal/alerts", headers, body: resolvedPayload });
    expect(r2.statusCode).toBe(202);
    const id2 = (JSON.parse(r2.body) as { results: Array<{ incidentId: string }> }).results[0]?.incidentId;

    // Resolved alert updates the same incident, not a new one
    expect(id1).toBe(id2);
  });
});
