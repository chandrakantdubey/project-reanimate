import { z } from "zod";

const ConfigSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  DEFAULT_PROJECT_ID: z
    .string()
    .uuid()
    .default("00000000-0000-0000-0000-000000000001"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace"])
    .default("info"),

  // Telemetry backends
  PROMETHEUS_URL: z.string().url().default("http://localhost:9090"),
  LOKI_URL: z.string().url().default("http://localhost:3100"),
  TEMPO_URL: z.string().url().default("http://localhost:3200"),

  // GitHub integration
  GITHUB_TOKEN: z.string().optional(),
  GITHUB_WORKLOAD_REPO: z.string().default("reanimate/shop-workload"),

  // LLM provider
  LLM_PROVIDER: z.enum(["openai", "anthropic", "mock"]).default("mock"),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default("gpt-4o"),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default("claude-3-5-sonnet-20241022"),
  LLM_MAX_COST_PER_INVESTIGATION_USD: z.coerce.number().default(0.50),

  // Policy
  REMEDIATION_POLICY_VERSION: z.string().default("v1"),
  WORKLOAD_REPO: z.string().default(""),

  // Shop services
  PAYMENT_SERVICE_URL: z.string().url().default("http://localhost:3012"),
});

export type WorkerConfig = z.infer<typeof ConfigSchema>;

export function loadWorkerConfig(): WorkerConfig {
  const result = ConfigSchema.safeParse(process.env);
  if (!result.success) {
    const missing = result.error.issues.map((i) => i.path.join(".")).join(", ");
    console.error(`[Reanimate Worker] Missing configuration: ${missing}`);
    process.exit(1);
  }
  return result.data;
}
