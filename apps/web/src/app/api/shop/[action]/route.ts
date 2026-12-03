/**
 * Server-side route to the Reanimate Shop storefront (same origin, no CORS).
 * GET  /api/shop/products  → storefront /products
 * POST /api/shop/checkout  → storefront /checkout (which calls checkout → payment)
 *
 * Both need a signed-in user (middleware checks first; both re-check here).
 */
import type { NextRequest } from "next/server";
import { sessionFromCookie } from "@/lib/session";

const STOREFRONT_URL = process.env["STOREFRONT_URL"] ?? "http://localhost:3010";

export async function GET(req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  const { action } = await ctx.params;
  if (action !== "products") return Response.json({ error: "not_found" }, { status: 404 });
  if (!(await sessionFromCookie(req.headers.get("cookie")))) {
    return Response.json({ error: "sign_in_required" }, { status: 401 });
  }
  return relay(await fetch(`${STOREFRONT_URL}/products`, { cache: "no-store", signal: AbortSignal.timeout(5000) }));
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  const { action } = await ctx.params;
  if (action !== "checkout") return Response.json({ error: "not_found" }, { status: 404 });
  if (!(await sessionFromCookie(req.headers.get("cookie")))) {
    return Response.json({ status: "failed", error: "sign_in_required" }, { status: 401 });
  }
  const body = await req.text();
  if (body.length > 4096) return Response.json({ error: "payload_too_large" }, { status: 413 });
  try {
    return relay(
      await fetch(`${STOREFRONT_URL}/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(15_000),
      })
    );
  } catch {
    return Response.json({ status: "failed", error: "storefront_unavailable" }, { status: 502 });
  }
}

async function relay(res: Response) {
  return new Response(await res.text(), {
    status: res.status,
    headers: { "Content-Type": "application/json" },
  });
}
