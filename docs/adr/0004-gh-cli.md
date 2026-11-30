# ADR 0004 — GitHub access through the authenticated `gh` CLI

- **Status:** Accepted for MVP
- **Date:** 2026-11-30

## Context

The original design assumed a GitHub App with a scoped installation token. Reanimate targets one
workload repository owned by the operator. A GitHub App adds app registration, a private key and
token exchange, with no benefit for a single repository.

## Decision

All GitHub reads and writes go through the host's authenticated `gh` CLI (`apps/worker/src/github/gh.ts`):
fixed argument lists through `execFile` (no shell), validated repository/ref/SHA values, timeouts.
No GitHub token lives in `.env` or in process configuration. Only the worker calls `gh`; the API,
the web app, the verifier and the model have no GitHub access.

## Consequences

- The `gh` login's scopes (here `repo`, `workflow`) are broader than the Contents + Pull Requests
  permissions a GitHub App could be limited to. Mitigation: the code only calls the contents,
  refs, compare, issues and pulls endpoints, and PR creation rechecks approval, verification,
  branch freshness and diff identity first.
- Multi-tenant or multi-repo use should move to a GitHub App with per-installation tokens.
