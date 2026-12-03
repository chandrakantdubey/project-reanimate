import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { timingSafeEqual } from "crypto";
import { resolveSession, roleAtLeast, type Pool, type Role, type SessionUser } from "@reanimate/core";
import type { Config } from "../config.js";

export const SESSION_COOKIE = "reanimate_session";

export type Caller =
  | { kind: "anonymous" }
  | { kind: "service"; role: "approver"; actor: string }
  | { kind: "user"; role: Role; actor: string; user: SessionUser };

declare module "fastify" {
  interface FastifyRequest {
    caller: Caller;
  }
}

/**
 * Route policy: first match wins. `public` needs no caller; otherwise the minimum role.
 * Anything under /v1 that is not listed falls through to the defaults below
 * (GET → viewer, other methods → approver), so a new route is locked down until listed.
 */
const POLICY: Array<{ method: string; path: RegExp; need: Role | "public" }> = [
  { method: "*", path: /^\/v1\/replay\//, need: "public" },
  { method: "POST", path: /^\/v1\/auth\/(login|logout)$/, need: "public" },
  { method: "GET", path: /^\/v1\/auth\/me$/, need: "public" },
  { method: "POST", path: /^\/v1\/incidents\/[^/]+\/(acknowledge|investigations)$/, need: "operator" },
  { method: "POST", path: /^\/v1\/investigations\/[^/]+\/proposals$/, need: "operator" },
  { method: "POST", path: /^\/v1\/lab\/runs(\/[^/]+\/reset)?$/, need: "operator" },
  { method: "POST", path: /^\/v1\/proposals\/[^/]+\/(approve|reject|pull-request)$/, need: "approver" },
];

export function requiredRole(method: string, path: string): Role | "public" {
  const rule = POLICY.find((r) => (r.method === "*" || r.method === method) && r.path.test(path));
  if (rule) return rule.need;
  return method === "GET" || method === "HEAD" ? "viewer" : "approver";
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    const raw = part.slice(i + 1).trim();
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(raw);
    } catch {
      out[part.slice(0, i).trim()] = raw; // malformed escape: keep raw; it will simply not match a session
    }
  }
  return out;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function problem(reply: FastifyReply, request: FastifyRequest, status: 401 | 403, detail: string) {
  return reply.status(status).send({
    type: `https://reanimate.dev/errors/${status === 401 ? "unauthorized" : "forbidden"}`,
    title: status === 401 ? "Unauthorized" : "Forbidden",
    status,
    detail,
    traceId: request.id,
  });
}

export async function registerAuthPlugin(app: FastifyInstance, config: Config, pool: Pool): Promise<void> {
  app.decorateRequest("caller", null as never);

  app.addHook("onRequest", async (request, reply) => {
    const path = request.url.split("?")[0] ?? request.url;
    request.caller = { kind: "anonymous" };

    // Health and metrics: loopback-only in deployment; never forwarded by the reverse proxy
    if (path === "/healthz" || path === "/readyz" || path === "/metrics") return;

    // Alertmanager webhook: its own shared secret
    if (path.startsWith("/internal/alerts")) {
      const auth = request.headers["authorization"] ?? "";
      if (!safeEqual(auth, `Bearer ${config.ALERTMANAGER_WEBHOOK_SECRET}`)) {
        return problem(reply, request, 401, "Invalid or missing webhook secret");
      }
      return;
    }

    if (!path.startsWith("/v1/")) return;

    // Resolve the caller: service bearer (scripts/tests) or a session cookie (people)
    const auth = request.headers["authorization"];
    if (auth?.startsWith("Bearer ")) {
      if (!safeEqual(auth, `Bearer ${config.REANIMATE_API_SECRET}`)) {
        return problem(reply, request, 401, "Invalid bearer token");
      }
      request.caller = { kind: "service", role: "approver", actor: "service" };
    } else {
      const token = parseCookies(request.headers["cookie"])[SESSION_COOKIE];
      const user = token ? await resolveSession(pool, token) : null;
      if (user) request.caller = { kind: "user", role: user.role, actor: user.email, user };
    }

    // CSRF defence in depth (cookies are also SameSite=Lax): any browser-originated
    // mutation, including login and logout, must come from our own origin.
    // The service bearer is not a browser credential and is exempt.
    const mutating = request.method !== "GET" && request.method !== "HEAD";
    if (mutating && config.PUBLIC_ORIGIN && request.caller.kind !== "service") {
      if (request.headers["origin"] !== config.PUBLIC_ORIGIN) {
        return problem(reply, request, 403, "Cross-origin request rejected");
      }
    }
    const need = requiredRole(request.method, path);
    if (need === "public") return;
    if (request.caller.kind === "anonymous") return problem(reply, request, 401, "Sign in required");
    if (!roleAtLeast(request.caller.role, need)) {
      return problem(reply, request, 403, `This action needs the ${need} role; you are ${request.caller.role}`);
    }

    // CSRF defence in depth for cookie-authenticated mutations (cookies are also SameSite=Lax)
    if (request.caller.kind === "user" && request.method !== "GET" && request.method !== "HEAD" && config.PUBLIC_ORIGIN) {
      if (request.headers["origin"] !== config.PUBLIC_ORIGIN) {
        return problem(reply, request, 403, "Cross-origin request rejected");
      }
    }
  });
}
