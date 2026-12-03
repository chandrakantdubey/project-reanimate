import { listIncidents, getLabStatus, type IncidentSummary, type LabStatus } from "@/lib/api";
import Link from "next/link";
import { StatusBadge, statusForIncident } from "@/components/ui/StatusBadge";

function formatRelativeTime(ts: string): string {
  const diff = Date.now() - new Date(ts).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function SeverityIcon({ severity }: { severity: string }) {
  const colors: Record<string, string> = {
    critical: "var(--color-firing)",
    warning: "var(--color-warning)",
    info: "var(--color-info)",
  };
  return (
    <span
      className="w-2 h-2 rounded-full inline-block shrink-0"
      style={{ background: colors[severity] ?? "var(--color-text-muted)" }}
      role="img"
      aria-label={`${severity} severity`}
    />
  );
}

export default async function IncidentsPage({
  searchParams,
}: {
  searchParams?: Promise<{ status?: string; service?: string }>;
}) {
  const params = await searchParams;
  let incidents: IncidentSummary[] = [];
  let error: string | null = null;
  let health: LabStatus["readiness"]["checks"] | null;
  try {
    health = (await getLabStatus()).readiness.checks;
  } catch {
    health = null;
  }

  try {
    const result = await listIncidents({
      ...(params?.status ? { status: params.status } : {}),
      ...(params?.service ? { service: params.service } : {}),
      limit: 50,
    });
    incidents = result.items;
  } catch (err) {
    error = err instanceof Error ? err.message : "Failed to load incidents";
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1
            className="text-lg font-semibold"
            style={{ color: "var(--color-text-primary)" }}
          >
            Mission Control
          </h1>
          <p className="text-sm mt-0.5" style={{ color: "var(--color-text-secondary)" }}>
            Every alert becomes one incident here, with its evidence and AI diagnosis. Open one to follow it.
          </p>
          <p className="text-xs mt-0.5" style={{ color: "var(--color-text-muted)" }}>
            {incidents.length} incident{incidents.length !== 1 ? "s" : ""}
            {params?.status ? ` · ${params.status}` : ""}
          </p>
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Integration health" style={{ color: "var(--color-text-muted)" }}>
          {health === null ? (
            <li style={{ color: "var(--color-warning)" }}>Integration health unavailable</li>
          ) : (
            health.map((c) => (
              <li key={c.name} className="flex items-center gap-1.5" title={c.message}>
                <span aria-hidden="true" style={{ color: c.passed ? "var(--color-healthy)" : "var(--color-firing)" }}>●</span>
                {c.name}
                <span className="sr-only">{c.passed ? "available" : "unavailable"}</span>
              </li>
            ))
          )}
        </ul>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2 mb-5" role="group" aria-label="Filter incidents">
        {[
          { label: "All", status: undefined },
          { label: "Firing", status: "firing" },
          { label: "Acknowledged", status: "acknowledged" },
          { label: "Resolved", status: "resolved" },
        ].map((f) => {
          const isActive = (f.status ?? "") === (params?.status ?? "");
          return (
            <Link
              key={f.label}
              href={f.status ? `/incidents?status=${f.status}` : "/incidents"}
              className="px-3 py-1.5 rounded text-xs font-medium transition-colors"
              style={{
                background: isActive ? "var(--color-surface-3)" : "transparent",
                color: isActive ? "var(--color-text-primary)" : "var(--color-text-muted)",
                border: `1px solid ${isActive ? "var(--color-border)" : "transparent"}`,
              }}
              aria-current={isActive ? "page" : undefined}
            >
              {f.label}
            </Link>
          );
        })}
      </div>

      {/* Error state */}
      {error && (
        <div
          className="rounded-lg p-4 mb-4 text-sm"
          style={{
            background: "var(--color-firing-bg)",
            border: "1px solid var(--color-firing-border)",
            color: "var(--color-firing)",
          }}
          role="alert"
        >
          Failed to load incidents: {error}
        </div>
      )}

      {/* Empty state */}
      {!error && incidents.length === 0 && (
        <div
          className="rounded-xl border p-12 text-center"
          style={{
            background: "var(--color-surface-1)",
            borderColor: "var(--color-border)",
          }}
        >
          <div className="text-4xl mb-3" aria-hidden="true" style={{ color: "var(--color-life)" }}>
            ⚡
          </div>
          <p className="font-medium mb-1" style={{ color: "var(--color-text-primary)" }}>
            No incidents
          </p>
          <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
            {params?.status
              ? `No ${params.status} incidents found`
              : "All services are alive. Break one on purpose in the Incident Lab to see Reanimate work."}
          </p>
          {!params?.status && (
            <Link href="/lab" className="inline-block mt-4 px-4 py-2 rounded text-sm font-medium" style={{ background: "var(--color-ai-bg)", border: "1px solid var(--color-ai-border)", color: "var(--color-ai)" }}>
              Open the Incident Lab →
            </Link>
          )}
        </div>
      )}

      {/* Incident list */}
      {incidents.length > 0 && (
        <div className="rounded-xl border overflow-hidden" style={{ borderColor: "var(--color-border)" }}>
          <table className="w-full text-sm" aria-label="Incidents">
            <thead>
              <tr style={{ background: "var(--color-surface-2)", borderBottom: "1px solid var(--color-border)" }}>
                <th className="text-left px-4 py-3 font-medium text-xs" style={{ color: "var(--color-text-muted)" }}>SEVERITY</th>
                <th className="text-left px-4 py-3 font-medium text-xs" style={{ color: "var(--color-text-muted)" }}>ALERT</th>
                <th className="text-left px-4 py-3 font-medium text-xs" style={{ color: "var(--color-text-muted)" }}>SERVICE</th>
                <th className="text-left px-4 py-3 font-medium text-xs hidden sm:table-cell" style={{ color: "var(--color-text-muted)" }}>ENV</th>
                <th className="text-left px-4 py-3 font-medium text-xs hidden md:table-cell" style={{ color: "var(--color-text-muted)" }}>STATUS</th>
                <th className="text-left px-4 py-3 font-medium text-xs" style={{ color: "var(--color-text-muted)" }}>STARTED</th>
              </tr>
            </thead>
            <tbody>
              {incidents.map((inc, i) => (
                <tr
                  key={inc.id}
                  style={{
                    background: i % 2 === 0 ? "var(--color-surface-1)" : "var(--color-surface-0)",
                    borderBottom: "1px solid var(--color-border-subtle)",
                  }}
                >
                  <td className="px-4 py-3">
                    <SeverityIcon severity={inc.severity} />
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/incidents/${inc.id}`}
                      className="font-medium hover:underline"
                      style={{ color: "var(--color-text-primary)" }}
                    >
                      {inc.alertname}
                    </Link>
                    {inc.summary && (
                      <p className="text-xs mt-0.5" style={{ color: "var(--color-text-muted)" }}>
                        {inc.summary}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs" style={{ color: "var(--color-text-secondary)" }}>
                    {inc.service}
                  </td>
                  <td className="px-4 py-3 text-xs hidden sm:table-cell" style={{ color: "var(--color-text-muted)" }}>
                    {inc.environment}
                  </td>
                  <td className="px-4 py-3 hidden md:table-cell">
                    <StatusBadge
                      color={statusForIncident(inc.status, inc.severity)}
                      label={inc.status}
                      pulse={inc.status === "firing"}
                      size="sm"
                    />
                  </td>
                  <td className="px-4 py-3 text-xs whitespace-nowrap" style={{ color: "var(--color-text-muted)" }}>
                    {formatRelativeTime(inc.startsAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
