/**
 * Server-side proxy from the browser to the Reanimate API.
 * Keeps REANIMATE_API_SECRET on the server. Only /v1/* paths are forwarded.
 *
 * Limitation: this proxy is not itself authenticated, so the web app must stay
 * private (localhost) until real user auth (OIDC) is added.
 */
import type { NextRequest } from "next/server";

const API_URL = process.env["API_URL"] ?? "http://localhost:3001";

async function forward(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  if (path.some((p) => p === ".." || p.includes("/"))) {
    return Response.json({ title: "Bad Request", status: 400 }, { status: 400 });
  }
  const target = new URL(`/v1/${path.join("/")}`, API_URL);
  target.search = req.nextUrl.search;

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const secret = process.env["REANIMATE_API_SECRET"];
  if (secret) headers["Authorization"] = `Bearer ${secret}`;

  const res = await fetch(target, {
    method: req.method,
    headers,
    ...(req.method === "GET" || req.method === "HEAD" ? {} : { body: await req.text() }),
    cache: "no-store",
  });
  return new Response(res.body, {
    status: res.status,
    headers: { "Content-Type": res.headers.get("Content-Type") ?? "application/json" },
  });
}

export const GET = forward;
export const POST = forward;
