/** Reanimate mark: a lightning bolt across a stitched tile (the reanimation spark) */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="26" height="26" rx="6" fill="#1b1430" stroke="#6b46c1" strokeWidth="1.5" />
      <path d="M5 9h4M5 19h4M19 9h4M19 19h4" stroke="#3a4256" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="1.5 2" />
      <path className="bolt-flicker" d="M15.5 4 8.5 15.5h5L11.5 24l8-12h-5.2L15.5 4Z" fill="#7ee787" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-2.5 font-semibold text-sm" style={{ color: "var(--color-text-primary)" }}>
      <LogoMark />
      <span>Reanimate</span>
    </span>
  );
}
