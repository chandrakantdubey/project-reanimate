"use client";

type StatusColor = "firing" | "warning" | "healthy" | "ai" | "info" | "muted";

const colorMap: Record<StatusColor, { bg: string; border: string; text: string; dot: string }> = {
  firing: {
    bg: "bg-red-900/20",
    border: "border-red-700/40",
    text: "text-red-400",
    dot: "bg-red-500",
  },
  warning: {
    bg: "bg-yellow-900/20",
    border: "border-yellow-700/40",
    text: "text-yellow-400",
    dot: "bg-yellow-500",
  },
  healthy: {
    bg: "bg-green-900/20",
    border: "border-green-700/40",
    text: "text-green-400",
    dot: "bg-green-500",
  },
  ai: {
    bg: "bg-purple-900/20",
    border: "border-purple-700/40",
    text: "text-purple-400",
    dot: "bg-purple-500",
  },
  info: {
    bg: "bg-blue-900/20",
    border: "border-blue-700/40",
    text: "text-blue-400",
    dot: "bg-blue-500",
  },
  muted: {
    bg: "bg-gray-900/20",
    border: "border-gray-700/40",
    text: "text-gray-400",
    dot: "bg-gray-500",
  },
};

export function statusForIncident(
  status: string,
  severity?: string
): StatusColor {
  if (status === "resolved") return "healthy";
  if (severity === "critical" || status === "firing") return "firing";
  if (severity === "warning") return "warning";
  return "info";
}

export function statusForInvestigation(state: string): StatusColor {
  if (state === "hypothesis_ready") return "healthy";
  if (state === "insufficient_evidence") return "warning";
  if (state === "failed") return "firing";
  if (["collecting", "analyzing", "queued"].includes(state)) return "info";
  return "muted";
}

interface Props {
  color: StatusColor;
  label: string;
  pulse?: boolean;
  size?: "sm" | "md";
}

export function StatusBadge({ color, label, pulse = false, size = "md" }: Props) {
  const c = colorMap[color];
  const textSize = size === "sm" ? "text-xs" : "text-xs";
  const px = size === "sm" ? "px-2 py-0.5" : "px-2.5 py-1";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium ${textSize} ${px} ${c.bg} ${c.border} ${c.text}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${c.dot} ${pulse && color === "firing" ? "animate-pulse" : ""}`}
        aria-hidden="true"
      />
      {label}
    </span>
  );
}
