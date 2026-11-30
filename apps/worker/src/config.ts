import { z } from "zod";

const ConfigSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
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

  // GitHub -- uses gh CLI auth, no token in env
  GITHUB_REPO: z.string().default("chandrakantdubey/reanimate-shop-workload"),
  GITHUB_BASE_BRANCH: z.string().default("main"),

  // LLM -- any OpenAI-compatible endpoint
  // Set LLM_PROVIDER=mock to skip the LLM call during development
  LLM_PROVIDER: z.enum(["openai_compatible", "mock"]).default("mock"),
  LLM_BASE_URL: z.string().url().optional(),
  LLM_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().default("gpt-4o"),
  LLM_MAX_COST_PER_INVESTIGATION_USD: z.coerce.number().default(0.5),

  // Policy
  REMEDIATION_POLICY_VERSION: z.string().default("v1"),

  // Shop services
  PAYMENT_SERVICE_URL: z
    .string()
    .url()
    .default("http://localhost:3012"),
});

export type WorkerConfig = z.infer<typeof ConfigSchema>;

export function loadWorkerConfig(): WorkerConfig {
  // Treat LLM_BASE_URL being set as openai_compatible mode
  const env = { ...process.env };
  if (env["LLM_BASE_URL"] && !env["LLM_PROVIDER"]) {
    env["LLM_PROVIDER"] = "openai_compatible";
  }

  const result = ConfigSchema.safeParse(env);
  if (!result.success) {
    const missing = result.error.issues.map((i) => i.path.join(".")).join(", ");
    console.error(`[Reanimate Worker] Missing configuration: ${missing}`);
    process.exit(1);
  }
  return result.data;
}
