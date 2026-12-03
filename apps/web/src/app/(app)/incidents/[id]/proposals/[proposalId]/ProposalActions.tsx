"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { approveProposal, rejectProposal, createPullRequest } from "@/lib/api";
import { randomUUID } from "@/lib/uuid";

interface Props {
  proposal: {
    id: string;
    state: string;
    version: number;
    diffHash: string;
    baseSha: string;
    policyVersion: string;
  };
  verification: { status: string } | null;
  approval: { decision: string } | null;
  incidentId: string;
}

export function ProposalActions({ proposal, verification, approval }: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prUrl, setPrUrl] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [showRejectForm, setShowRejectForm] = useState(false);
  // While the worker is verifying or opening the PR, refresh until the state settles
  const transient = ["patch_proposed", "verifying", "pr_pending"].includes(proposal.state) || (proposal.state === "awaiting_approval" && !verification);
  useEffect(() => {
    if (!transient) return;
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [transient, router]);

  const canApprove =
    proposal.state === "awaiting_approval" &&
    verification?.status === "passed" &&
    !approval;
  const canReject =
    ["awaiting_approval", "approved"].includes(proposal.state) && !approval;
  const canCreatePR =
    proposal.state === "approved" && approval?.decision === "approved";

  async function handleApprove() {
    setLoading(true);
    setError(null);
    try {
      await approveProposal(proposal.id, {
        proposalVersion: proposal.version,
        diffHash: proposal.diffHash,
        baseSha: proposal.baseSha,
        policyVersion: proposal.policyVersion,
      });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approval failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleReject() {
    if (!rejectReason.trim()) {
      setError("Rejection reason is required");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await rejectProposal(proposal.id, {
        proposalVersion: proposal.version,
        reason: rejectReason,
      });
      setShowRejectForm(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rejection failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleCreatePR() {
    setLoading(true);
    setError(null);
    try {
      const result = await createPullRequest(proposal.id, randomUUID());
      if (result.prUrl) {
        setPrUrl(result.prUrl);
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "PR creation failed");
    } finally {
      setLoading(false);
    }
  }

  if (!canApprove && !canReject && !canCreatePR && !prUrl) {
    return null;
  }

  return (
    <section aria-labelledby="actions-heading">
      <h2
        id="actions-heading"
        className="text-xs font-medium mb-3"
        style={{ color: "var(--color-text-muted)" }}
      >
        ACTIONS
      </h2>

      <div
        className="rounded-xl border p-4 space-y-3"
        style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}
      >
        {error && (
          <p
            className="text-xs p-2 rounded"
            role="alert"
            style={{
              background: "var(--color-firing-bg)",
              border: "1px solid var(--color-firing-border)",
              color: "var(--color-firing)",
            }}
          >
            {error}
          </p>
        )}

        {prUrl && (
          <div
            className="p-3 rounded text-xs"
            style={{
              background: "var(--color-healthy-bg)",
              border: "1px solid var(--color-healthy-border)",
              color: "var(--color-healthy)",
            }}
          >
            ✓ Draft PR created:{" "}
            <a href={prUrl} target="_blank" rel="noopener noreferrer" className="underline font-medium break-all">
              {prUrl}
            </a>
          </div>
        )}

        {canApprove && !prUrl && (
          <button
            onClick={handleApprove}
            disabled={loading}
            className="w-full px-4 py-2 rounded text-sm font-medium disabled:opacity-40 transition-opacity"
            style={{
              background: "var(--color-healthy-bg)",
              border: "1px solid var(--color-healthy-border)",
              color: "var(--color-healthy)",
              cursor: loading ? "not-allowed" : "pointer",
            }}
            aria-busy={loading}
          >
            {loading ? "Approving…" : "Approve exact diff"}
          </button>
        )}

        {canCreatePR && !prUrl && (
          <button
            onClick={handleCreatePR}
            disabled={loading}
            className="w-full px-4 py-2 rounded text-sm font-medium disabled:opacity-40 transition-opacity"
            style={{
              background: "var(--color-info-bg)",
              border: "1px solid var(--color-info-border)",
              color: "var(--color-info)",
              cursor: loading ? "not-allowed" : "pointer",
            }}
            aria-busy={loading}
          >
            {loading ? "Creating PR…" : "Open draft PR"}
          </button>
        )}

        {canReject && !showRejectForm && !prUrl && (
          <button
            onClick={() => setShowRejectForm(true)}
            disabled={loading}
            className="w-full px-4 py-2 rounded text-sm font-medium disabled:opacity-40 transition-opacity"
            style={{
              background: "var(--color-firing-bg)",
              border: "1px solid var(--color-firing-border)",
              color: "var(--color-firing)",
              cursor: loading ? "not-allowed" : "pointer",
            }}
          >
            Reject
          </button>
        )}

        {showRejectForm && (
          <div className="space-y-2">
            <label className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              Rejection reason (required)
              <textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded text-sm resize-none"
                rows={3}
                style={{
                  background: "var(--color-surface-2)",
                  border: "1px solid var(--color-border)",
                  color: "var(--color-text-primary)",
                  display: "block",
                }}
                placeholder="Explain why this proposal is being rejected…"
                aria-required="true"
              />
            </label>
            <div className="flex gap-2">
              <button
                onClick={handleReject}
                disabled={loading || !rejectReason.trim()}
                className="flex-1 px-3 py-1.5 rounded text-xs font-medium disabled:opacity-40"
                style={{
                  background: "var(--color-firing-bg)",
                  border: "1px solid var(--color-firing-border)",
                  color: "var(--color-firing)",
                  cursor: loading ? "not-allowed" : "pointer",
                }}
              >
                {loading ? "Rejecting…" : "Confirm rejection"}
              </button>
              <button
                onClick={() => setShowRejectForm(false)}
                className="px-3 py-1.5 rounded text-xs"
                style={{ color: "var(--color-text-muted)", cursor: "pointer" }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <p className="text-xs pt-1" style={{ color: "var(--color-text-muted)" }}>
          Approval and PR creation are separate authorized actions.
          Approval is bound to the exact diff hash, base SHA and policy version above.
        </p>
      </div>
    </section>
  );
}
