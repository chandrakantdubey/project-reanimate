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
});

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(): Config {
  const result = ConfigSchema.safeParse(process.env);
  if (!result.success) {
    const missing = result.error.issues.map((i) => i.path.join(".")).join(", ");
    console.error(`[Reanimate API] Missing or invalid configuration: ${missing}`);
    process.exit(1);
  }
  return result.data;
}
