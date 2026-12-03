/**
 * Where this incident is in the Reanimate workflow, and what a person should do next.
 * Derived only from persisted state (incident, investigation, proposal, timeline events).
 */
type StepState = "done" | "current" | "pending" | "stopped" | "skipped";

export interface ProgressInput {
  incidentStatus: string;
  investigationState: string | null;
  proposalState: string | null;
  remediationWithheld: boolean;
  prOpened: boolean;
  /** Replace the "Next" guidance (e.g. for read-only replays) */
  note?: string;
}

interface Step {
  label: string;
  state: StepState;
}

export function computeProgress(p: ProgressInput): { steps: Step[]; next: string; tone: "info" | "life" | "warning" | "firing" } {
  const inv = p.investigationState;
  const prop = p.proposalState;
  const analysed = inv === "hypothesis_ready" || inv === "insufficient_evidence";
  const verified = !!prop && ["awaiting_approval", "approved", "pr_pending", "pr_failed", "pr_opened"].includes(prop);
  const approved = !!prop && ["approved", "pr_pending", "pr_failed", "pr_opened"].includes(prop);
  const resolved = p.incidentStatus === "resolved";
  // No fix path: withheld by policy, no evidence, or the service recovered before anyone asked for one
  const noFix = p.remediationWithheld || inv === "insufficient_evidence" || (resolved && !prop);

  const s = (cond: boolean, current: boolean): StepState => (cond ? "done" : current ? "current" : "pending");
  const steps: Step[] = [
    { label: "Alert fired", state: "done" },
    { label: "Evidence gathered", state: s(analysed || inv === "analyzing", inv === "queued" || inv === "collecting" || !inv) },
    {
      label: "AI diagnosis",
      state: inv === "failed" ? "stopped" : inv === "insufficient_evidence" ? "stopped" : s(inv === "hypothesis_ready", inv === "analyzing"),
    },
    { label: "Fix proposed", state: noFix ? "skipped" : s(!!prop, inv === "hypothesis_ready" && !prop) },
    { label: "Verified in sandbox", state: noFix ? "skipped" : prop === "validation_failed" ? "stopped" : s(verified, prop === "patch_proposed" || prop === "verifying") },
    { label: "Human approved", state: noFix ? "skipped" : prop === "rejected" ? "stopped" : s(approved, prop === "awaiting_approval") },
    { label: "Draft PR", state: noFix ? "skipped" : s(p.prOpened, prop === "approved" || prop === "pr_pending" || prop === "pr_failed") },
    { label: "Service alive again", state: resolved ? "done" : "pending" },
  ];

  let next: string;
  let tone: "info" | "life" | "warning" | "firing" = "info";
  if (resolved) {
    next = p.prOpened
      ? "It's alive: the alert cleared. The fix waits as a draft PR for a human to merge; nothing was merged or deployed automatically."
      : prop
      ? "It's alive: the alert cleared."
      : "It's alive: the alert cleared after the lab was reset. No fix was requested for this incident.";
    tone = "life";
  } else if (!inv || inv === "queued" || inv === "collecting") {
    next = "Collecting metrics, logs, traces and deployments around the alert. This page updates by itself.";
  } else if (inv === "analyzing") {
    next = "The AI is reading the evidence bundle (usually 20–40 seconds).";
  } else if (inv === "failed") {
    next = "The investigation failed (see the reason on the right). You can re-run it.";
    tone = "firing";
  } else if (inv === "insufficient_evidence") {
    next = "Not enough evidence to name a cause, so Reanimate refuses to guess and proposes no change.";
    tone = "warning";
  } else if (p.remediationWithheld) {
    next = "The cause is outside this service's configuration, so no patch is proposed (by design). Fix the dependency; the alert clears when it recovers.";
    tone = "warning";
  } else if (!prop) {
    next = "Read the diagnosis below. If it is a configuration regression, click “Request remediation” to get a verified patch.";
  } else if (prop === "patch_proposed" || prop === "verifying") {
    next = "The patch is being checked in an isolated sandbox against an independent regression test.";
  } else if (prop === "awaiting_approval") {
    next = "Open the proposal, review the exact diff, and approve it if you agree.";
  } else if (prop === "approved" || prop === "pr_failed") {
    next = "Approved. Open the proposal and create the draft pull request.";
  } else if (prop === "pr_pending") {
    next = "Opening the draft pull request on GitHub…";
  } else if (prop === "pr_opened") {
    next = "Draft PR opened. Reset the lab run to restore the service and watch the alert clear.";
    tone = "life";
  } else {
    next = `Proposal is ${prop.replace(/_/g, " ")}.`;
    tone = "warning";
  }
  return { steps, next, tone };
}

const DOT: Record<StepState, { bg: string; fg: string; mark: string }> = {
  done: { bg: "var(--color-life-bg)", fg: "var(--color-life)", mark: "✓" },
  current: { bg: "var(--color-ai-bg)", fg: "var(--color-ai)", mark: "●" },
  pending: { bg: "var(--color-surface-2)", fg: "var(--color-text-muted)", mark: "○" },
  stopped: { bg: "var(--color-warning-bg)", fg: "var(--color-warning)", mark: "!" },
  skipped: { bg: "var(--color-surface-2)", fg: "var(--color-text-muted)", mark: "–" },
};

export function IncidentProgress(props: ProgressInput) {
  const computed = computeProgress(props);
  const { steps, tone } = computed;
  const next = props.note ?? computed.next;
  const toneColor = { info: "var(--color-info)", life: "var(--color-life)", warning: "var(--color-warning)", firing: "var(--color-firing)" }[tone];
  return (
    <section aria-label="Incident progress" className="rounded-xl p-4 mb-6 stitched" style={{ background: "var(--color-surface-1)" }}>
      <ol className="flex flex-wrap gap-x-1 gap-y-2 items-center">
        {steps.map((st, i) => {
          const d = DOT[st.state];
          return (
            <li key={st.label} className="flex items-center gap-1">
              <span
                className={`flex items-center gap-1.5 text-xs px-2 py-1 rounded-full ${st.state === "current" ? "pulse-life" : ""}`}
                style={{ background: d.bg, color: d.fg }}
                aria-current={st.state === "current" ? "step" : undefined}
              >
                <span aria-hidden="true">{d.mark}</span>
                {st.label}
                <span className="sr-only"> ({st.state})</span>
              </span>
              {i < steps.length - 1 && <span aria-hidden="true" className="text-xs" style={{ color: "var(--color-stitch)" }}>┄</span>}
            </li>
          );
        })}
      </ol>
      <p className="text-sm mt-3" style={{ color: toneColor }} role="status">
        <span className="font-medium">{props.note ? "Outcome: " : "Next: "}</span>
        {next}
      </p>
    </section>
  );
}
