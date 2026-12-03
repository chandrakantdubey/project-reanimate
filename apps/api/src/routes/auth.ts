import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  authenticate,
  AuthBusyError,
  clearFailures,
  createSession,
  deleteSession,
  registerAttempt,
  throttleKey,
  SESSION_TTL_MS,
  type Pool,
} from "@reanimate/core";
import { SESSION_COOKIE, parseCookies } from "../plugins/auth.js";
import type { Config } from "../config.js";

const LoginBody = z.object({
  email: z.string().email().max(200),
  password: z.string().min(1).max(200),
});

export async function registerAuthRoutes(app: FastifyInstance, pool: Pool, config: Config): Promise<void> {
  const secure = config.PUBLIC_ORIGIN?.startsWith("https://") ?? false;
  const cookie = (value: string, maxAgeSeconds: number) =>
    `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? "; Secure" : ""}`;

  app.post("/v1/auth/login", { bodyLimit: 4096 }, async (request, reply) => {
    const key = throttleKey(request.ip);
    if (!(await registerAttempt(pool, key))) {
      return reply.status(429).send({
        type: "https://reanimate.dev/errors/rate-limited",
        title: "Too Many Requests",
        status: 429,
        detail: "Too many failed sign-in attempts. Try again in 15 minutes.",
        traceId: request.id,
      });
    }
    const body = LoginBody.safeParse(request.body);
    let user;
    try {
      user = body.success ? await authenticate(pool, body.data.email, body.data.password) : null;
    } catch (err) {
      if (!(err instanceof AuthBusyError)) throw err;
      return reply.status(503).header("Retry-After", "5").send({
        type: "https://reanimate.dev/errors/busy",
        title: "Service Unavailable",
        status: 503,
        detail: "Too many sign-ins in progress. Try again in a few seconds.",
        traceId: request.id,
      });
    }
    if (!user) {
      // The attempt was already recorded by registerAttempt
      // Same answer whether the email exists or not
      return reply.status(401).send({
        type: "https://reanimate.dev/errors/unauthorized",
        title: "Unauthorized",
        status: 401,
        detail: "Email or password is incorrect",
        traceId: request.id,
      });
    }
    await clearFailures(pool, key);
    const session = await createSession(pool, user.id);
    await pool.query(
      `INSERT INTO audit_events (actor, action, entity_type, entity_id, correlation_id) VALUES ($1, 'login', 'user', $2, $3)`,
      [user.email, user.id, request.id]
    );
    reply.header("Set-Cookie", cookie(session.token, Math.floor(SESSION_TTL_MS / 1000)));
    return reply.send({ user: { email: user.email, role: user.role } });
  });

  app.post("/v1/auth/logout", async (request, reply) => {
    const token = parseCookies(request.headers["cookie"])[SESSION_COOKIE];
    if (token) await deleteSession(pool, token);
    reply.header("Set-Cookie", cookie("", 0));
    return reply.send({ ok: true });
  });

  app.get("/v1/auth/me", async (request, reply) => {
    const c = request.caller;
    if (c.kind === "anonymous") return reply.send({ user: null });
    return reply.send({ user: { email: c.actor, role: c.role } });
  });
}
