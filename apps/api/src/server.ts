import Fastify from "fastify";
import fastifyCors from "@fastify/cors";
import fastifyHelmet from "@fastify/helmet";
import { loadConfig } from "./config.js";
import { createPool, runMigrations, loadEnv } from "@reanimate/core";
import { registerAuthPlugin } from "./plugins/auth.js";
import { registerErrorHandler } from "./plugins/errors.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerAlertRoutes } from "./routes/alerts.js";
import { registerIncidentRoutes } from "./routes/incidents.js";
import { registerLabRoutes } from "./routes/lab.js";
import { registerReplayRoutes } from "./routes/replay.js";
import { registerProposalRoutes } from "./routes/proposals.js";
import { registerMetricsRoute } from "./routes/metrics.js";
import { registerAuthRoutes } from "./routes/auth.js";

export async function buildServer() {
  const config = loadConfig();

  const app = Fastify({
    logger: {
      level: config.LOG_LEVEL,
      ...(config.NODE_ENV === "development"
        ? { transport: { target: "pino-pretty" } }
        : {}),
    },
    requestIdHeader: "x-correlation-id",
    requestIdLogLabel: "correlationId",
    disableRequestLogging: false,
    trustProxy: config.TRUST_PROXY ? config.TRUST_PROXY.split(",").map((a) => a.trim()) : false,
  });

  // Security headers
  await app.register(fastifyHelmet, {
    contentSecurityPolicy: false, // configured by Next.js
  });

  // CORS
  await app.register(fastifyCors, {
    origin: config.CORS_ORIGINS.split(",").map((o) => o.trim()),
    credentials: true,
  });

  // Database pool on the app instance
  const pool = createPool(config.DATABASE_URL);
  app.decorate("db", pool);
  app.decorate("config", config);

  // Plugins
  await registerAuthPlugin(app, config, pool);
  await registerErrorHandler(app);

  // Routes
  await registerAuthRoutes(app, pool, config);
  await registerHealthRoutes(app, pool);
  await registerAlertRoutes(app, pool, config);
  await registerIncidentRoutes(app, pool);
  await registerLabRoutes(app, pool, config);
  await registerReplayRoutes(app);
  await registerProposalRoutes(app, pool);
  await registerMetricsRoute(app, pool);

  return { app, pool, config };
}

async function start() {
  const envFile = loadEnv();
  const { app, pool, config } = await buildServer();
  app.log.info({ envFile: envFile ?? "none (using process environment)" }, "Configuration loaded");

  // Run migrations on startup
  try {
    await runMigrations(pool);
    app.log.info("Database migrations complete");
  } catch (err) {
    app.log.error({ err }, "Database migration failed");
    process.exit(1);
  }

  try {
    await app.listen({ port: config.PORT, host: config.HOST });
    app.log.info(`Reanimate API listening on ${config.HOST}:${config.PORT}`);
  } catch (err) {
    app.log.error({ err }, "Failed to start server");
    process.exit(1);
  }

  const shutdown = async () => {
    app.log.info("Shutting down...");
    await app.close();
    await pool.end();
    process.exit(0);
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

// Only auto-start when this file is the main entry point (not imported in tests)
const isMain =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith("server.js") || process.argv[1].endsWith("server.ts"));

if (isMain) {
  start();
}
