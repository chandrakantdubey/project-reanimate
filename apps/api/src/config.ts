import { z } from "zod";

const ConfigSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  REANIMATE_API_SECRET: z.string().min(16),
  ALERTMANAGER_WEBHOOK_SECRET: z.string().min(16),
  DEFAULT_PROJECT_ID: z
    .string()
    .uuid()
    .default("00000000-0000-0000-0000-000000000001"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace"])
    .default("info"),
  CHECKOUT_SERVICE_URL: z.string().url().default("http://localhost:3011"),
  PAYMENT_SERVICE_URL: z.string().url().default("http://localhost:3012"),
  PROMETHEUS_URL: z.string().url().default("http://localhost:9090"),
  ALERTMANAGER_URL: z.string().url().default("http://localhost:9093"),
  /** Comma-separated CORS origins */
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  /**
   * Interface to bind. Alertmanager and Prometheus run in Docker and reach the API via
   * host-gateway, so it listens on all interfaces; the host firewall keeps 3001 private.
   */
  HOST: z.string().min(1).default("0.0.0.0"),
  /** Public browser origin (e.g. https://43-205-111-8.sslip.io). Enables Secure cookies and the Origin check. */
  PUBLIC_ORIGIN: z.string().url().optional(),
  /**
   * Proxy hops whose X-Forwarded-For is believed (comma-separated IPs/CIDRs, e.g. "127.0.0.1").
   * Unset: X-Forwarded-For is ignored and request.ip is the socket address.
   */
  TRUST_PROXY: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().optional()),
  /** Hosted-demo abuse limits */
  LAB_MAX_RUNS_PER_DAY: z.coerce.number().int().min(0).default(12),
});

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(): Config {
  const result = ConfigSchema.safeParse(process.env);
  if (!result.success) {
    const missing = result.error.issues.map((i) => i.path.join(".")).join(", ");
    console.error(`[Reanimate API] Missing or invalid configuration: ${missing}`);
    process.exit(1);
  }
  // Fail closed: without PUBLIC_ORIGIN the CSRF Origin check and Secure cookies are off
  if (result.data.NODE_ENV === "production" && !result.data.PUBLIC_ORIGIN) {
    console.error("[Reanimate API] PUBLIC_ORIGIN is required when NODE_ENV=production");
    process.exit(1);
  }
  return result.data;
}
