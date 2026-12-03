import { getProposal, type ProposalDetail } from "@/lib/api";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ProposalActions } from "./ProposalActions";

function proposalStatusColor(state: string) {
  if (state === "pr_opened") return "healthy" as const;
  if (["awaiting_approval", "approved"].includes(state)) return "info" as const;
  if (["validation_failed", "pr_failed", "rejected"].includes(state)) return "firing" as const;
  if (["verifying", "pr_pending"].includes(state)) return "warning" as const;
  return "muted" as const;
}

function PolicyCheckRow({ rule, passed, detail }: { rule: string; passed: boolean; detail?: string | undefined }) {
  return (
    <li className="flex items-start gap-2 text-sm py-1.5">
      <span
        className="w-4 h-4 rounded-full flex items-center justify-center text-xs shrink-0 mt-0.5"
        style={{
          background: passed ? "var(--color-healthy-bg)" : "var(--color-firing-bg)",
          color: passed ? "var(--color-healthy)" : "var(--color-firing)",
          border: `1px solid ${passed ? "var(--color-healthy-border)" : "var(--color-firing-border)"}`,
        }}
        aria-label={passed ? "passed" : "failed"}
      >
        {passed ? "✓" : "✗"}
      </span>
      <div>
        <span style={{ color: "var(--color-text-primary)" }}>{rule}</span>
        {detail && (
          <p className="text-xs mt-0.5" style={{ color: "var(--color-text-muted)" }}>
            {detail}
          </p>
        )}
      </div>
    </li>
  );
}

/** What a reviewer is doing on this page, step by step, and where the proposal is now */
function ReviewSteps({ state, diffHash, baseSha, policy }: { state: string; diffHash: string; baseSha: string; policy: string }) {
  const verified = ["awaiting_approval", "approved", "pr_pending", "pr_failed", "pr_opened"].includes(state);
  const approved = ["approved", "pr_pending", "pr_failed", "pr_opened"].includes(state);
  const steps = [
    { t: "Read the diff", d: "One allow-listed value in one file. Nothing else may change.", done: true },
    { t: "Check the sandbox", d: "The old value must fail an independent regression test and the new value must pass.", done: verified, stop: state === "validation_failed" },
    { t: "Approve the exact change", d: `Binds to diff ${diffHash.slice(0, 8)}, base ${baseSha.slice(0, 8)}, policy ${policy}. Any drift voids it.`, done: approved, stop: state === "rejected" },
    { t: "Open the draft PR", d: "A separate click. It is a draft for humans to merge; nothing deploys.", done: state === "pr_opened" },
  ];
  const current = steps.findIndex((x) => !x.done);
  return (
    <ol className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-6" aria-label="Review steps">
      {steps.map((x, i) => {
        const color = x.stop ? "var(--color-warning)" : x.done ? "var(--color-life)" : i === current ? "var(--color-ai)" : "var(--color-text-muted)";
        return (
          <li key={x.t} className="rounded-lg p-3 stitched" style={{ background: "var(--color-surface-1)" }} aria-current={i === current ? "step" : undefined}>
            <p className="text-sm font-medium" style={{ color }}>
              {x.stop ? "! " : x.done ? "✓ " : i === current ? "● " : "○ "}
              {x.t}
            </p>
            <p className="text-xs mt-1" style={{ color: "var(--color-text-muted)" }}>{x.d}</p>
          </li>
        );
      })}
    </ol>
  );
}

export default async function ProposalPage({
  params,
}: {
  params: Promise<{ id: string; proposalId: string }>;
}) {
  const { id: incidentId, proposalId } = await params;
  let detail: ProposalDetail;

  try {
    detail = await getProposal(proposalId);
  } catch {
    notFound();
  }

  const { proposal, verification, approval, pullRequest } = detail;
  const action = proposal.action as {
    type: string;
    filePath?: string;
    configKey?: string;
    expectedCurrentValue?: string;
    proposedValue?: string;
    rationale?: string;
    evidenceIds?: string[];
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6">
      {/* Breadcrumb */}
      <nav className="text-xs mb-4" aria-label="Breadcrumb">
        <Link href="/incidents" className="underline" style={{ color: "var(--color-text-muted)" }}>
          Mission Control
        </Link>
        <span className="mx-2" style={{ color: "var(--color-text-muted)" }} aria-hidden="true">/</span>
        <Link href={`/incidents/${incidentId}`} className="underline" style={{ color: "var(--color-text-muted)" }}>
          Incident
        </Link>
        <span className="mx-2" style={{ color: "var(--color-text-muted)" }} aria-hidden="true">/</span>
        <span style={{ color: "var(--color-text-secondary)" }}>Remediation Review</span>
      </nav>

      {/* Header */}
      <div
        className="rounded-xl border p-5 mb-6"
        style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}
      >
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <StatusBadge
                color={proposalStatusColor(proposal.state)}
                label={proposal.state.replace(/_/g, " ")}
              />
              <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                v{proposal.version} · policy {proposal.policyVersion}
              </span>
            </div>
            <h1 className="text-xl font-semibold mb-1" style={{ color: "var(--color-text-primary)" }}>
              Review the proposed fix
            </h1>
            <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
              {action.rationale ?? "Configuration correction based on investigation evidence."}
            </p>
          </div>
          <div className="text-right text-xs space-y-1" style={{ color: "var(--color-text-muted)" }}>
            <div>
              <code className="font-mono">{proposal.repo}</code>
            </div>
            <div>Base: <code className="font-mono">{proposal.baseSha.slice(0, 8)}</code></div>
            <div>Base branch: <code className="font-mono">{proposal.baseBranch}</code></div>
          </div>
        </div>
      </div>

      <ReviewSteps state={proposal.state} diffHash={proposal.diffHash} baseSha={proposal.baseSha} policy={proposal.policyVersion} />

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Diff + verification */}
        <div className="lg:col-span-2 space-y-6 min-w-0">
          {/* Proposed change */}
          <section aria-labelledby="change-heading">
            <h2
              id="change-heading"
              className="text-xs font-medium mb-3"
              style={{ color: "var(--color-text-muted)" }}
            >
              PROPOSED CHANGE
            </h2>
            <div
              className="rounded-xl border p-4"
              style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}
            >
              <dl className="grid sm:grid-cols-2 gap-3 text-sm mb-4">
                {[
                  ["File", action.filePath ?? "—"],
                  ["Config key", action.configKey ?? "—"],
                  ["Current value", action.expectedCurrentValue ?? "—"],
                  ["Proposed value", action.proposedValue ?? "—"],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs mb-0.5" style={{ color: "var(--color-text-muted)" }}>{label}</dt>
                    <dd className="font-mono text-sm" style={{ color: "var(--color-text-primary)" }}>{value}</dd>
                  </div>
                ))}
              </dl>

              {action.evidenceIds && action.evidenceIds.length > 0 && (
                <div>
                  <p className="text-xs mb-1" style={{ color: "var(--color-text-muted)" }}>
                    Supporting evidence IDs:
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {action.evidenceIds.map((id) => (
                      <code
                        key={id}
                        className="text-xs px-1.5 py-0.5 rounded"
                        style={{ background: "var(--color-surface-3)", color: "var(--color-text-mono)" }}
                      >
                        {id.slice(0, 8)}
                      </code>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Unified diff */}
          <section aria-labelledby="diff-heading">
            <h2
              id="diff-heading"
              className="text-xs font-medium mb-3"
              style={{ color: "var(--color-text-muted)" }}
            >
              UNIFIED DIFF
            </h2>
            <div
              className="rounded-xl border overflow-hidden"
              style={{ background: "var(--color-surface-0)", borderColor: "var(--color-border)" }}
            >
              <div
                className="flex items-center justify-between px-4 py-2 text-xs border-b"
                style={{ background: "var(--color-surface-2)", borderColor: "var(--color-border)", color: "var(--color-text-muted)" }}
              >
                <span>Diff hash:</span>
                <code className="font-mono" style={{ color: "var(--color-text-mono)" }}>
                  {proposal.diffHash.slice(0, 16)}…
                </code>
              </div>
              <pre
                className="p-4 text-xs overflow-x-auto leading-relaxed"
                style={{ color: "var(--color-text-mono)", fontFamily: "var(--font-mono)" }}
                aria-label="Unified diff" tabIndex={0}
              >
                <code>{proposal.diffContent || "— diff not available —"}</code>
              </pre>
            </div>
          </section>

          {/* Verification */}
          {verification && (
            <section aria-labelledby="verification-heading">
              <h2
                id="verification-heading"
                className="text-xs font-medium mb-3"
                style={{ color: "var(--color-text-muted)" }}
              >
                ISOLATED VERIFICATION
              </h2>
              <div
                className="rounded-xl border p-5 space-y-4"
                style={{
                  background: "var(--color-surface-1)",
                  borderColor: verification.status === "passed" ? "var(--color-healthy-border)" : "var(--color-border)",
                }}
              >
                <div className="flex items-center gap-3">
                  <StatusBadge
                    color={verification.status === "passed" ? "healthy" : verification.status === "failed" ? "firing" : "warning"}
                    label={verification.status}
                  />
                  <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                    Policy checks: {verification.policyChecks.filter((c) => c.passed).length}/{verification.policyChecks.length} passed
                  </span>
                </div>

                {verification.policyChecks.length > 0 && (
                  <ul className="divide-y" style={{ borderColor: "var(--color-border-subtle)" }} aria-label="Policy checks">
                    {verification.policyChecks.map((c) => (
                      <PolicyCheckRow key={c.rule} rule={c.rule} passed={c.passed} detail={c.detail} />
                    ))}
                  </ul>
                )}

                {/* Original result */}
                {verification.originalResult && (
                  <div>
                    <p className="text-xs font-medium mb-1" style={{ color: "var(--color-text-muted)" }}>
                      Original revision (must FAIL targeted test):
                    </p>
                    <div
                      className="rounded p-3 text-xs font-mono"
                      style={{
                        background: "var(--color-surface-0)",
                        color: verification.originalResult.passed ? "var(--color-firing)" : "var(--color-healthy)",
                      }}
                    >
                      Exit {verification.originalResult.exitCode} · {verification.originalResult.passed ? "PASSED (unexpected)" : "FAILED (expected)"}
                      {verification.originalResult.output && (
                        <pre className="mt-2 whitespace-pre-wrap opacity-70">
                      {String(verification.originalResult.output).slice(0, 500)}
                        </pre>
                      )}
                    </div>
                  </div>
                )}

                {/* Patched result */}
                {verification.patchedResult && (
                  <div>
                    <p className="text-xs font-medium mb-1" style={{ color: "var(--color-text-muted)" }}>
                      Patched revision (must PASS all tests):
                    </p>
                    <div
                      className="rounded p-3 text-xs font-mono"
                      style={{
                        background: "var(--color-surface-0)",
                        color: verification.patchedResult.passed ? "var(--color-healthy)" : "var(--color-firing)",
                      }}
                    >
                      Exit {verification.patchedResult.exitCode} · {verification.patchedResult.passed ? "PASSED" : "FAILED"}
                      {verification.patchedResult.output && (
                        <pre className="mt-2 whitespace-pre-wrap opacity-70">
                      {String(verification.patchedResult.output).slice(0, 500)}
                        </pre>
                      )}
                    </div>
                  </div>
                )}

                <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                  Verification ran in an isolated, credential-free sandbox with no network access.
                  A passing verification does <em>not</em> guarantee production recovery —
                  that requires separate deployment and measurement.
                </p>
              </div>
            </section>
          )}
        </div>

        {/* Approval sidebar */}
        <div className="space-y-5 min-w-0">
          {/* Approval state */}
          <section aria-labelledby="approval-heading">
            <h2
              id="approval-heading"
              className="text-xs font-medium mb-3"
              style={{ color: "var(--color-text-muted)" }}
            >
              APPROVAL
            </h2>

            {approval ? (
              <div
                className="rounded-xl border p-4"
                style={{
                  background: approval.decision === "approved" ? "var(--color-healthy-bg)" : "var(--color-firing-bg)",
                  borderColor: approval.decision === "approved" ? "var(--color-healthy-border)" : "var(--color-firing-border)",
                }}
              >
                <p className="font-medium text-sm mb-1" style={{ color: approval.decision === "approved" ? "var(--color-healthy)" : "var(--color-firing)" }}>
                  {approval.decision === "approved" ? "✓ Approved" : "✗ Rejected"}
                </p>
                <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                  by {approval.actorId} at {new Date(approval.at).toLocaleString()}
                </p>
              </div>
            ) : (
              <div
                className="rounded-xl border p-4 text-sm"
                style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}
              >
                <p style={{ color: "var(--color-text-secondary)" }}>
                  Awaiting approval.
                </p>
                <p className="text-xs mt-1" style={{ color: "var(--color-text-muted)" }}>
                  Approval is bound to the exact diff hash, base SHA and policy version.
                  Any change invalidates this proposal.
                </p>
              </div>
            )}
          </section>

          {/* PR receipt: only shown once GitHub has returned a PR */}
          {pullRequest && (
            <section aria-labelledby="pr-heading">
              <h2 id="pr-heading" className="text-xs font-medium mb-3" style={{ color: "var(--color-text-muted)" }}>
                DRAFT PULL REQUEST
              </h2>
              <div className="rounded-xl border p-4 text-sm" style={{ background: "var(--color-healthy-bg)", borderColor: "var(--color-healthy-border)" }}>
                <a href={pullRequest.url} target="_blank" rel="noopener noreferrer" className="underline font-medium break-all" style={{ color: "var(--color-healthy)" }}>
                  #{pullRequest.number} on {proposal.repo}
                </a>
                <p className="text-xs mt-1 font-mono break-all" style={{ color: "var(--color-text-muted)" }}>{pullRequest.headRef}</p>
                <p className="text-xs mt-2" style={{ color: "var(--color-text-muted)" }}>
                  Reanimate never merges or deploys. Recovery is confirmed only after a human merges and deploys.
                </p>
              </div>
            </section>
          )}

          {/* Identity */}
          <section aria-labelledby="identity-heading">
            <h2
              id="identity-heading"
              className="text-xs font-medium mb-3"
              style={{ color: "var(--color-text-muted)" }}
            >
              PROPOSAL IDENTITY
            </h2>
            <div
              className="rounded-xl border p-4 space-y-2 text-xs"
              style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}
            >
              {[
                ["Proposal ID", proposal.id.slice(0, 8) + "…"],
                ["Diff hash", proposal.diffHash.slice(0, 16) + "…"],
                ["Base SHA", proposal.baseSha.slice(0, 8) + "…"],
                ["Policy version", proposal.policyVersion],
                ["Version", String(proposal.version)],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-2">
                  <span style={{ color: "var(--color-text-muted)" }}>{label}</span>
                  <code className="font-mono" style={{ color: "var(--color-text-mono)" }}>{value}</code>
                </div>
              ))}
            </div>
          </section>

          {/* Actions (client component) */}
          <ProposalActions
            proposal={proposal}
            verification={verification ?? null}
            approval={approval ?? null}
            incidentId={incidentId}
          />
        </div>
      </div>
    </div>
  );
}
