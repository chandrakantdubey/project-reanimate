/**
 * Same-origin proxy from the browser to the Reanimate API. Only /v1/* paths are forwarded.
 *
 * The proxy holds no credential. It passes the caller's session cookie and Origin through,
 * and the API enforces sign-in, roles and the CSRF Origin check. Set-Cookie from
 * /v1/auth/login and /v1/auth/logout is passed back to the browser.
 */
import type { NextRequest } from "next/server";

const API_URL = process.env["API_URL"] ?? "http://localhost:3001";
const SEGMENT = /^[\w.-]+$/;

async function forward(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  if (path.some((p) => p === ".." || p === "." || !SEGMENT.test(p))) {
    return Response.json({ title: "Bad Request", status: 400 }, { status: 400 });
  }
  const target = new URL(`/v1/${path.join("/")}`, API_URL);
  target.search = req.nextUrl.search;

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const cookie = req.headers.get("cookie");
  if (cookie) headers["Cookie"] = cookie;
  const origin = req.headers.get("origin");
  if (origin) headers["Origin"] = origin;
  // Client address for login throttling: Caddy sets a single, trusted X-Forwarded-For
  const forwardedFor = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwardedFor) headers["X-Forwarded-For"] = forwardedFor;
  const accept = req.headers.get("accept");
  if (accept) headers["Accept"] = accept;

  const res = await fetch(target, {
    method: req.method,
    headers,
    ...(req.method === "GET" || req.method === "HEAD" ? {} : { body: await req.text() }),
    cache: "no-store",
    redirect: "manual",
  });
  const out = new Headers({ "Content-Type": res.headers.get("Content-Type") ?? "application/json" });
  for (const c of res.headers.getSetCookie()) out.append("Set-Cookie", c);
  if (res.headers.get("Content-Type")?.startsWith("text/event-stream")) {
    out.set("Cache-Control", "no-cache, no-transform");
    out.set("X-Accel-Buffering", "no");
  }
  return new Response(res.body, { status: res.status, headers: out });
}

export const GET = forward;
export const POST = forward;
