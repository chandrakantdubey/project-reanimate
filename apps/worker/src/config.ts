import { z } from "zod";

/** Treat empty strings from .env as "not set" */
const optionalString = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z.string().optional()
);
const optionalUrl = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z.string().url().optional()
);

const ConfigSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  DEFAULT_PROJECT_ID: z.string().uuid().default("00000000-0000-0000-0000-000000000001"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),

  // Telemetry backends
  PROMETHEUS_URL: z.string().url().default("http://localhost:9090"),
  LOKI_URL: z.string().url().default("http://localhost:3100"),
  TEMPO_URL: z.string().url().default("http://localhost:3200"),

  // GitHub — the gh CLI provides auth; no token in env
  GITHUB_REPO: z.string().regex(/^[\w.-]+\/[\w.-]+$/).default("chandrakantdubey/reanimate-shop-workload"),
  GITHUB_BASE_BRANCH: z.string().default("main"),
  /** Path of the checkout config file inside the workload repo (remediation allowlist) */
  WORKLOAD_CONFIG_PATH: z.string().default("src/config/checkout.ts"),

  // LLM — any OpenAI-compatible endpoint. LLM_PROVIDER=mock forces offline mode.
  LLM_PROVIDER: z.enum(["openai_compatible", "mock"]).optional(),
  LLM_BASE_URL: optionalUrl,
  LLM_API_KEY: optionalString,
  LLM_MODEL: optionalString,
  LLM_MAX_COST_PER_INVESTIGATION_USD: z.coerce.number().default(0.5),
  /** Rolling 24h cap on prompt+completion tokens across all investigations. 0 disables. */
  LLM_DAILY_TOKEN_BUDGET: z.coerce.number().int().min(0).default(0),

  /** Hosted demo: close unmerged Reanimate PRs older than this many hours. 0 disables. */
  PR_AUTO_CLOSE_HOURS: z.coerce.number().min(0).default(0),
  REMEDIATION_POLICY_VERSION: z.string().default("v1"),

  /** Service topology used to widen evidence collection: "caller:callee,..." */
  SERVICE_DEPENDENCIES: z.string().default("storefront:checkout,checkout:payment"),

  // Shop services (lab controller targets)
  PAYMENT_SERVICE_URL: z.string().url().default("http://localhost:3012"),
  CHECKOUT_SERVICE_URL: z.string().url().default("http://localhost:3011"),
});

type ParsedConfig = z.infer<typeof ConfigSchema>;
export type WorkerConfig = Omit<ParsedConfig, "LLM_PROVIDER" | "LLM_MODEL"> & {
  LLM_PROVIDER: "openai_compatible" | "mock";
  LLM_MODEL: string;
};

export function loadWorkerConfig(): WorkerConfig {
  const result = ConfigSchema.safeParse(process.env);
  if (!result.success) {
    const problems = result.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    console.error(`[Reanimate Worker] Invalid configuration: ${problems}`);
    process.exit(1);
  }
  const c = result.data;

  // Mode: explicit LLM_PROVIDER wins; otherwise a configured endpoint means real calls.
  const provider = c.LLM_PROVIDER ?? (c.LLM_BASE_URL ? "openai_compatible" : "mock");

  if (provider === "openai_compatible") {
    const missing = [
      !c.LLM_BASE_URL && "LLM_BASE_URL",
      !c.LLM_API_KEY && "LLM_API_KEY",
      !c.LLM_MODEL && "LLM_MODEL",
    ].filter(Boolean);
    if (missing.length > 0) {
      console.error(
        `[Reanimate Worker] LLM endpoint mode needs ${missing.join(", ")}. ` +
          `Set them in .env, or set LLM_PROVIDER=mock for offline development.`
      );
      process.exit(1);
    }
  }

  return { ...c, LLM_PROVIDER: provider, LLM_MODEL: c.LLM_MODEL ?? "mock-v1" };
}
