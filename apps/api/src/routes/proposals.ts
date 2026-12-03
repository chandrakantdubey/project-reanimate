import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "@reanimate/core";
import {
  ApproveProposalRequest,
  RejectProposalRequest,
  CreatePullRequestRequest,
} from "@reanimate/contracts";

/** Audit identity: the signed-in user's email, or "service" for the API bearer. */
function actorOf(request: FastifyRequest): string {
  return request.caller.kind === "anonymous" ? "anonymous" : request.caller.actor;
}

export async function registerProposalRoutes(
  app: FastifyInstance,
  pool: Pool
): Promise<void> {
  // GET /v1/proposals/:id
  app.get("/v1/proposals/:id", async (request, reply) => {
    const { id } = request.params as { id: string };

    const proposal = await pool.query(
      `SELECT id, incident_id, investigation_id, repo, base_branch, base_sha,
              action, diff_content, diff_hash, policy_version, state, version,
              stale_reason, created_at, updated_at
       FROM patch_proposals WHERE id = $1`,
      [id]
    );
    if (!proposal.rows[0]) {
      return reply.status(404).send({ type: "not-found", title: "Not Found", status: 404, traceId: request.id });
    }

    const verification = await pool.query(
      `SELECT id, proposal_id, runner_image_digest, diff_hash, base_sha, policy_version,
              status, original_result, patched_result, policy_checks, started_at, completed_at
       FROM verification_runs WHERE proposal_id = $1 ORDER BY started_at DESC LIMIT 1`,
      [id]
    );

    const approval = await pool.query(
      `SELECT id, proposal_id, actor_id, decision, rejection_reason, proposal_version,
              diff_hash, base_sha, policy_version, at
       FROM approvals WHERE proposal_id = $1 ORDER BY at DESC LIMIT 1`,
      [id]
    );

    const pr = await pool.query(
      "SELECT number, url, head_ref, created_at FROM pull_requests WHERE proposal_id = $1",
      [id]
    );

    return reply.status(200).send({
      pullRequest: pr.rows[0]
        ? { number: pr.rows[0].number, url: pr.rows[0].url, headRef: pr.rows[0].head_ref, createdAt: (pr.rows[0].created_at as Date).toISOString() }
        : undefined,
      proposal: rowToProposal(proposal.rows[0]!),
      verification: verification.rows[0] ? rowToVerification(verification.rows[0]) : undefined,
      approval: approval.rows[0] ? rowToApproval(approval.rows[0]) : undefined,
    });
  });

  // POST /v1/proposals/:id/approve
  app.post("/v1/proposals/:id/approve", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = ApproveProposalRequest.safeParse(request.body);
    if (!body.success) {
      return reply.status(422).send({ type: "validation", title: "Invalid request", status: 422, detail: body.error.message, traceId: request.id });
    }

    const { proposalVersion, diffHash, baseSha, policyVersion } = body.data;
    const actorId = actorOf(request);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const proposal = await client.query(
        `SELECT id, state, version, diff_hash, base_sha, policy_version
         FROM patch_proposals WHERE id = $1 FOR UPDATE`,
        [id]
      );

      const p = proposal.rows[0];
      if (!p) {
        await client.query("ROLLBACK");
        return reply.status(404).send({ type: "not-found", title: "Not Found", status: 404, traceId: request.id });
      }

      // Validate all identity fields
      if (
        p.state !== "awaiting_approval" ||
        p.version !== proposalVersion ||
        p.diff_hash !== diffHash ||
        p.base_sha !== baseSha ||
        p.policy_version !== policyVersion
      ) {
        await client.query("ROLLBACK");
        return reply.status(409).send({
          type: "https://reanimate.dev/errors/conflict",
          title: "Conflict",
          status: 409,
          detail: "Proposal state, version, diff hash, base SHA, or policy version mismatch. The proposal may be stale.",
          traceId: request.id,
        });
      }

      // Check verification passed
      const verification = await client.query(
        `SELECT status FROM verification_runs
         WHERE proposal_id = $1 AND status = 'passed'
         LIMIT 1`,
        [id]
      );
      if (!verification.rows[0]) {
        await client.query("ROLLBACK");
        return reply.status(409).send({
          type: "https://reanimate.dev/errors/conflict",
          title: "Conflict",
          status: 409,
          detail: "Proposal has no passing verification run",
          traceId: request.id,
        });
      }

      // Create approval record
      const approvalResult = await client.query(
        `INSERT INTO approvals
           (proposal_id, actor_id, decision, proposal_version, diff_hash, base_sha, policy_version)
         VALUES ($1, $2, 'approved', $3, $4, $5, $6)
         RETURNING id`,
        [id, actorId, proposalVersion, diffHash, baseSha, policyVersion]
      );

      // Update proposal state
      await client.query(
        `UPDATE patch_proposals SET state = 'approved', updated_at = now(), version = version + 1
         WHERE id = $1`,
        [id]
      );

      // Audit event
      await client.query(
        `INSERT INTO audit_events (actor, action, entity_type, entity_id, metadata)
         VALUES ($1, 'approve_proposal', 'patch_proposal', $2, $3)`,
        [actorId, id, JSON.stringify({ diffHash, baseSha, policyVersion })]
      );

      await client.query("COMMIT");
      return reply.status(200).send({ approvalId: approvalResult.rows[0].id });
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  });

  // POST /v1/proposals/:id/reject
  app.post("/v1/proposals/:id/reject", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = RejectProposalRequest.safeParse(request.body);
    if (!body.success) {
      return reply.status(422).send({ type: "validation", title: "Invalid request", status: 422, detail: body.error.message, traceId: request.id });
    }

    const { proposalVersion, reason } = body.data;
    const actorId = actorOf(request);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const proposal = await client.query(
        `SELECT id, state, version FROM patch_proposals WHERE id = $1 FOR UPDATE`,
        [id]
      );
      const p = proposal.rows[0];
      if (!p) {
        await client.query("ROLLBACK");
        return reply.status(404).send({ type: "not-found", title: "Not Found", status: 404, traceId: request.id });
      }

      if (
        !["awaiting_approval", "approved"].includes(p.state) ||
        p.version !== proposalVersion
      ) {
        await client.query("ROLLBACK");
        return reply.status(409).send({
          type: "https://reanimate.dev/errors/conflict",
          title: "Conflict",
          status: 409,
          detail: "Cannot reject proposal in its current state",
          traceId: request.id,
        });
      }

      const approvalResult = await client.query(
        `INSERT INTO approvals
           (proposal_id, actor_id, decision, rejection_reason, proposal_version, diff_hash, base_sha, policy_version)
         SELECT $1, $2, 'rejected', $3, $4, diff_hash, base_sha, policy_version
         FROM patch_proposals WHERE id = $1
         RETURNING id`,
        [id, actorId, reason, proposalVersion]
      );

      await client.query(
        `UPDATE patch_proposals SET state = 'rejected', updated_at = now(), version = version + 1 WHERE id = $1`,
        [id]
      );

      await client.query(
        `INSERT INTO audit_events (actor, action, entity_type, entity_id, metadata)
         VALUES ($1, 'reject_proposal', 'patch_proposal', $2, $3)`,
        [actorId, id, JSON.stringify({ reason })]
      );

      await client.query("COMMIT");
      return reply.status(200).send({ approvalId: approvalResult.rows[0].id });
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  });

  // POST /v1/proposals/:id/pull-request
  app.post("/v1/proposals/:id/pull-request", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = CreatePullRequestRequest.safeParse(request.body);
    if (!body.success) {
      return reply.status(422).send({ type: "validation", title: "Invalid request", status: 422, detail: body.error.message, traceId: request.id });
    }

    const { idempotencyKey } = body.data;

    // Idempotent: a recorded PR is returned as-is
    const existingPr = await pool.query(
      "SELECT number, url FROM pull_requests WHERE proposal_id = $1",
      [id]
    );
    if (existingPr.rows[0]) {
      return reply.status(200).send({
        prNumber: existingPr.rows[0].number,
        prUrl: existingPr.rows[0].url,
        created: false,
      });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query<{ state: string }>(
        "SELECT state FROM patch_proposals WHERE id = $1 FOR UPDATE",
        [id]
      );
      const state = current.rows[0]?.state;

      if (state === "pr_pending") {
        await client.query("ROLLBACK");
        return reply.status(202).send({ prNumber: null, prUrl: null, created: false, message: "PR creation already in progress" });
      }
      // approved → first attempt; pr_failed → explicit retry
      if (state !== "approved" && state !== "pr_failed") {
        await client.query("ROLLBACK");
        return reply.status(409).send({
          type: "https://reanimate.dev/errors/conflict",
          title: "Conflict",
          status: 409,
          detail: `Proposal is ${state ?? "missing"}; a PR needs an approved proposal`,
          traceId: request.id,
        });
      }

      await client.query(
        "UPDATE patch_proposals SET state = 'pr_pending', updated_at = now() WHERE id = $1",
        [id]
      );
      await client.query(
        `INSERT INTO outbox (event_type, entity_id, payload, job_key)
         VALUES ('pr.create', $1, $2, $3)
         ON CONFLICT (job_key) DO NOTHING`,
        [id, JSON.stringify({ proposalId: id }), `pr:create:${id}:${idempotencyKey}`]
      );
      await client.query(
        `INSERT INTO audit_events (actor, action, entity_type, entity_id, correlation_id, metadata)
         VALUES ($4, 'request_pull_request', 'patch_proposal', $1, $2, $3)`,
        [id, request.id, JSON.stringify({ retry: state === "pr_failed" }), actorOf(request)]
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }

    return reply.status(202).send({
      prNumber: null,
      prUrl: null,
      created: false,
      message: "PR creation queued. Check proposal status for result.",
    });
  });
}

function rowToProposal(r: Record<string, unknown>) {
  return {
    id: r.id,
    incidentId: r.incident_id,
    investigationId: r.investigation_id,
    repo: r.repo,
    baseBranch: r.base_branch,
    baseSha: r.base_sha,
    action: r.action,
    diffContent: r.diff_content,
    diffHash: r.diff_hash,
    policyVersion: r.policy_version,
    state: r.state,
    version: r.version,
    staleReason: r.stale_reason ?? null,
    createdAt: (r.created_at as Date).toISOString(),
    updatedAt: (r.updated_at as Date).toISOString(),
  };
}

function rowToVerification(r: Record<string, unknown>) {
  return {
    id: r.id,
    proposalId: r.proposal_id,
    runnerImageDigest: r.runner_image_digest,
    diffHash: r.diff_hash,
    baseSha: r.base_sha,
    policyVersion: r.policy_version,
    status: r.status,
    originalResult: r.original_result ?? null,
    patchedResult: r.patched_result ?? null,
    policyChecks: r.policy_checks ?? [],
    startedAt: (r.started_at as Date).toISOString(),
    completedAt: r.completed_at ? (r.completed_at as Date).toISOString() : null,
  };
}

function rowToApproval(r: Record<string, unknown>) {
  return {
    id: r.id,
    proposalId: r.proposal_id,
    actorId: r.actor_id,
    decision: r.decision,
    rejectionReason: r.rejection_reason ?? null,
    proposalVersion: r.proposal_version,
    diffHash: r.diff_hash,
    baseSha: r.base_sha,
    policyVersion: r.policy_version,
    at: (r.at as Date).toISOString(),
  };
}
