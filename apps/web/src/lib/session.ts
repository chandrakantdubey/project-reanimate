/**
 * Server-side session check against the API (the only place sessions are validated).
 * Used by middleware and by route handlers that do not go through the API proxy.
 */
export interface SessionInfo {
  email: string;
  role: "viewer" | "operator" | "approver";
}

export async function sessionFromCookie(cookieHeader: string | null): Promise<SessionInfo | null> {
  if (!cookieHeader || !cookieHeader.includes("reanimate_session=")) return null;
  try {
    const res = await fetch(`${process.env["API_URL"] ?? "http://localhost:3001"}/v1/auth/me`, {
      headers: { Cookie: cookieHeader },
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { user: SessionInfo | null };
    return body.user;
  } catch {
    return null;
  }
}
