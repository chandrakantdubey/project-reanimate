import Link from "next/link";
import { Wordmark } from "@/components/ui/Logo";

const STEPS = [
  { name: "Detect", body: "A real Prometheus alert fires; duplicates collapse into one durable incident.", tone: "info" },
  { name: "Gather", body: "Code, not the AI, pulls bounded metrics, logs, traces and deployment diffs, redacts them and hashes them.", tone: "info" },
  { name: "Diagnose", body: "The model reads the evidence bundle and must cite it. Unknown citations are rejected. No evidence, no answer.", tone: "ai" },
  { name: "Verify", body: "Only a configuration regression gets a patch, tested in a credential-free sandbox against an independent test.", tone: "ai" },
  { name: "Approve", body: "A person approves the exact diff hash, base commit and policy version. Any drift voids the approval.", tone: "life" },
  { name: "Reanimate", body: "A draft pull request opens on GitHub. Nothing merges or deploys by itself; the service comes back when people say so.", tone: "life" },
] as const;

const PARTS = [
  ["Prometheus + Alertmanager", "the nerves: they feel the pain and raise the alarm"],
  ["Loki · Tempo · OpenTelemetry", "the memory: what each service said and did"],
  ["Git history and diffs", "the past: what changed, and when"],
  ["An LLM under a strict schema", "the brain, kept on a short leash"],
  ["A disposable sandbox", "the test bench where a fix proves itself"],
  ["GitHub draft PRs + a human", "the hand on the switch"],
];

const TONE: Record<string, string> = { info: "var(--color-info)", ai: "var(--color-ai)", life: "var(--color-life)" };

export default function HomePage() {
  return (
    <main id="main-content" className="min-h-screen" style={{ background: "var(--color-surface-0)" }}>
      <header className="border-b px-4 sm:px-6 h-14 flex items-center justify-between" style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}>
        <Wordmark />
        <nav className="flex items-center gap-4 text-sm" aria-label="Site links">
          <Link href="/replay" style={{ color: "var(--color-text-secondary)" }}>Replay</Link>
          <Link href="/incidents" className="hidden sm:inline" style={{ color: "var(--color-text-secondary)" }}>Mission Control</Link>
          <Link
            href="/lab"
            className="px-3 py-1.5 rounded text-xs font-medium"
            style={{ background: "var(--color-ai-bg)", border: "1px solid var(--color-ai-border)", color: "var(--color-ai)" }}
          >
            Incident Lab →
          </Link>
        </nav>
      </header>

      <section className="lab-grid px-4 sm:px-6 pt-16 pb-12 text-center">
        <p
          className="inline-flex items-center gap-2 text-xs px-3 py-1 rounded-full mb-6"
          style={{ background: "var(--color-life-bg)", border: "1px solid var(--color-life-border)", color: "var(--color-life)" }}
        >
          <span aria-hidden="true" className="bolt-flicker">⚡</span> Kiroween 2026 · Frankenstein
        </p>
        <h1 className="text-3xl sm:text-5xl font-bold leading-tight mb-5" style={{ color: "var(--color-text-primary)" }}>
          From production alert
          <br />
          <span style={{ color: "var(--color-life)" }}>to verified fix.</span>
        </h1>
        <p className="max-w-2xl mx-auto text-base sm:text-lg mb-8" style={{ color: "var(--color-text-secondary)" }}>
          When a service dies at 3 a.m., the clues are scattered across dashboards, logs, traces and Git. Reanimate stitches
          them into one body of evidence, lets an AI explain the cause with citations, and brings the service back only
          through a tested patch that a human approves.
        </p>
        <div className="flex flex-wrap gap-3 justify-center">
          <Link href="/replay" className="px-5 py-2.5 rounded-lg text-sm font-medium text-white" style={{ background: "var(--color-ai-solid)" }}>
            Explore recorded investigations
          </Link>
          <Link
            href="/lab"
            className="px-5 py-2.5 rounded-lg text-sm font-medium"
            style={{ background: "var(--color-life-bg)", border: "1px solid var(--color-life-border)", color: "var(--color-life)" }}
          >
            Break the shop yourself (sign-in)
          </Link>
        </div>
        <p className="text-xs mt-3" style={{ color: "var(--color-text-muted)" }}>
          Replay needs no account. The live lab needs the judge sign-in from the submission.
        </p>
      </section>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 pb-16 space-y-12">
        <section aria-labelledby="how-heading">
          <h2 id="how-heading" className="text-xs font-medium mb-4" style={{ color: "var(--color-text-muted)" }}>
            HOW A SERVICE IS REANIMATED
          </h2>
          <ol className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {STEPS.map((s, i) => (
              <li key={s.name} className="rounded-xl p-4 stitched" style={{ background: "var(--color-surface-1)" }}>
                <p className="text-sm font-semibold mb-1" style={{ color: TONE[s.tone] }}>
                  <span className="font-mono mr-2" style={{ color: "var(--color-text-muted)" }}>{i + 1}</span>
                  {s.name}
                </p>
                <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="scenarios-heading">
          <h2 id="scenarios-heading" className="text-xs font-medium mb-4" style={{ color: "var(--color-text-muted)" }}>
            SAME SYMPTOMS, DIFFERENT CAUSES
          </h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <Link href="/replay/scenario-a" className="block rounded-xl p-5 border hover:border-[var(--color-life-border)]" style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}>
              <p className="text-xs mb-1" style={{ color: "var(--color-text-muted)" }}>RECORDED INVESTIGATION</p>
              <p className="font-semibold mb-2" style={{ color: "var(--color-text-primary)" }}>Client timeout regression</p>
              <p className="text-sm mb-3" style={{ color: "var(--color-text-secondary)" }}>
                A config change cuts checkout&apos;s payment deadline from 800 ms to 100 ms. Payment is fine at ~300 ms.
              </p>
              <p className="text-xs" style={{ color: "var(--color-life)" }}>→ cause found, fix verified, draft PR opened</p>
            </Link>
            <Link href="/replay/scenario-b" className="block rounded-xl p-5 border hover:border-[var(--color-warning-border)]" style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}>
              <p className="text-xs mb-1" style={{ color: "var(--color-text-muted)" }}>RECORDED INVESTIGATION</p>
              <p className="font-semibold mb-2" style={{ color: "var(--color-text-primary)" }}>Downstream dependency degradation</p>
              <p className="text-sm mb-3" style={{ color: "var(--color-text-secondary)" }}>
                Payment slows to ~1.5 s. Checkout&apos;s config is untouched. The 504s look exactly the same.
              </p>
              <p className="text-xs" style={{ color: "var(--color-warning)" }}>→ cause found, no patch: changing checkout would be wrong</p>
            </Link>
          </div>
        </section>

        <section aria-labelledby="parts-heading">
          <h2 id="parts-heading" className="text-xs font-medium mb-1" style={{ color: "var(--color-text-muted)" }}>
            STITCHED FROM PARTS THAT DON&apos;T USUALLY MEET
          </h2>
          <p className="text-sm mb-4" style={{ color: "var(--color-text-secondary)" }}>
            Monitoring tools, version control, a language model and a sandbox each live in a different team&apos;s world. Reanimate sews them into one creature.
          </p>
          <ul className="rounded-xl stitched divide-y divide-dashed" style={{ background: "var(--color-surface-1)", borderColor: "var(--color-stitch)" }}>
            {PARTS.map(([part, role]) => (
              <li key={part} className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 px-4 py-3" style={{ borderColor: "var(--color-stitch)" }}>
                <span className="text-sm font-medium sm:w-72 shrink-0" style={{ color: "var(--color-text-primary)" }}>{part}</span>
                <span className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{role}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="limits-heading" className="rounded-xl p-5 border" style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}>
          <h2 id="limits-heading" className="text-sm font-semibold mb-2" style={{ color: "var(--color-text-primary)" }}>What it will not do</h2>
          <ul className="text-sm space-y-1" style={{ color: "var(--color-text-secondary)" }}>
            <li>· Merge, deploy or roll back anything by itself.</li>
            <li>· Guess when evidence is missing: it answers &ldquo;insufficient evidence&rdquo; instead.</li>
            <li>· Learn which fault the lab injected: the investigation is blind to the scenario.</li>
            <li>· Patch anything other than one allow-listed configuration value in this demo.</li>
          </ul>
        </section>
      </div>
    </main>
  );
}
