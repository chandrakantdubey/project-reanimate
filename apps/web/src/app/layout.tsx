import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Reanimate — From alert to verified fix",
  description:
    "AI-powered incident investigation and verified remediation platform. Detect, correlate, investigate, explain, propose, verify, approve, remediate.",
  keywords: ["incident management", "SRE", "observability", "AI", "remediation"],
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0d0f10",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
