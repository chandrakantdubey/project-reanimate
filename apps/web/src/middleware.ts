/**
 * Sign-in gate for the hosted demo. Public: landing page, login, replay viewer,
 * and the API paths those pages use. Everything else needs a valid session.
 * The API re-checks every request and enforces roles; this only decides where to send people.
 */
import { NextResponse, type NextRequest } from "next/server";
import { sessionFromCookie } from "@/lib/session";

const PUBLIC_PAGES = [/^\/$/, /^\/login$/, /^\/replay(\/[\w.-]+)?$/];
const PUBLIC_API = [/^\/api\/reanimate\/replay\//, /^\/api\/reanimate\/auth\/(login|logout|me)$/];

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PUBLIC_PAGES.some((r) => r.test(pathname)) || PUBLIC_API.some((r) => r.test(pathname))) {
    return NextResponse.next();
  }
  const user = await sessionFromCookie(req.headers.get("cookie"));
  if (user) return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { type: "https://reanimate.dev/errors/unauthorized", title: "Unauthorized", status: 401, detail: "Sign in required" },
      { status: 401 }
    );
  }
  const login = new URL("/login", req.url);
  login.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  // Skip only Next internals and the favicon; every other path goes through the gate
  matcher: ["/((?!_next/|favicon\\.ico$).*)"],
};
