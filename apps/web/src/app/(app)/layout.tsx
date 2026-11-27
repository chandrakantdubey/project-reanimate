import { Nav } from "@/components/layout/Nav";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ background: "var(--color-surface-0)" }}
    >
      <Nav />
      <main id="main-content" className="flex-1">
        {children}
      </main>
    </div>
  );
}
