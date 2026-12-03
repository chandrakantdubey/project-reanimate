import { Worker as BullWorker, Queue } from "bullmq";
import pino from "pino";
import { runMigrations, getPool, checkConnection, loadEnv } from "@reanimate/core";
import { loadWorkerConfig } from "./config.js";
import { runInvestigateJob, type InvestigateJobData } from "./jobs/investigate.js";
import { dispatchPendingOutbox } from "./dispatcher.js";
import { runLabJob, reconcileLabRuns, type LabJobData } from "./jobs/lab.js";
import { sweepStalePullRequests } from "./jobs/pr-sweep.js";
import { runPrJob, type PrJobData } from "./jobs/pr.js";
import {
  runRemediationJob,
  runProposeJob,
  type RemediationJobData,
  type ProposeJobData,
} from "./jobs/remediation.js";

// Load the repo-root .env before anything reads configuration
const envFile = loadEnv();

const logger = pino({
  name: "worker",
  level: process.env["LOG_LEVEL"] ?? "info",
});

const config = loadWorkerConfig();
logger.info(
  {
    envFile: envFile ?? "none (using process environment)",
    llm: config.LLM_PROVIDER === "mock" ? "mock" : `${config.LLM_BASE_URL} model=${config.LLM_MODEL}`,
    workloadRepo: config.GITHUB_REPO,
  },
  "Configuration loaded"
);

// Verify database
const pool = getPool();
if (!(await checkConnection(pool))) {
  logger.error("Cannot connect to database — exiting");
  process.exit(1);
}

try {
  await runMigrations(pool);
  logger.info("Database migrations complete");
} catch (err) {
  logger.error({ err }, "Migration failed");
  process.exit(1);
}

// ─── BullMQ setup ─────────────────────────────────────────────────────────────

const connection = { url: config.REDIS_URL };

const investigationQueue = new Queue("investigation", { connection });
const labQueue = new Queue("lab", { connection });
const prQueue = new Queue("pull-requests", { connection });
const remediationQueue = new Queue("remediation", { connection });

// ─── Job handlers ─────────────────────────────────────────────────────────────

const investigationWorker = new BullWorker<InvestigateJobData>(
  "investigation",
  async (job) => {
    logger.info({ jobId: job.id }, "Processing investigation job");
    await runInvestigateJob(job.data, pool, config);
  },
  { connection, concurrency: 2, lockDuration: 120_000 }
);

const labWorker = new BullWorker<LabJobData>(
  "lab",
  async (job) => {
    // Job name comes from the outbox event type: lab.start | lab.reset
    const action = job.name === "lab.reset" ? "reset" : "start";
    logger.info({ jobId: job.id, action }, "Processing lab job");
    await runLabJob({ ...job.data, action }, pool, config);
  },
  { connection, concurrency: 1, lockDuration: 120_000 }
);

const prWorker = new BullWorker<PrJobData>(
  "pull-requests",
  async (job) => {
    logger.info({ jobId: job.id }, "Processing PR job");
    await runPrJob(job.data, pool, config);
  },
  { connection, concurrency: 1 }
);

const remediationWorker = new BullWorker<RemediationJobData | ProposeJobData>(
  "remediation",
  async (job) => {
    // remediation.propose → build proposal from evidence; remediation.verify → sandbox
    if (job.name === "remediation.propose") {
      logger.info({ jobId: job.id }, "Processing remediation proposal job");
      await runProposeJob(job.data as ProposeJobData, pool, config);
    } else {
      logger.info({ jobId: job.id }, "Processing remediation verification job");
      await runRemediationJob(job.data as RemediationJobData, pool);
    }
  },
  { connection, concurrency: 1 }
);

for (const w of [investigationWorker, labWorker, prWorker, remediationWorker]) {
  w.on("failed", (job, err) => {
    logger.error({ jobId: job?.id, err: err.message }, "Job failed");
  });
  w.on("error", (err) => {
    logger.error({ err: err.message }, "Worker error");
  });
}

// ─── Outbox dispatcher loop ──────────────────────────────────────────────────

async function dispatcherLoop() {
  const queues = {
    investigation: investigationQueue,
    lab: labQueue,
    pullRequests: prQueue,
    remediation: remediationQueue,
  };

  let tick = 0;
  for (;;) {
    if (tick++ % 3 === 0) {
      await reconcileLabRuns(pool, config).catch((err) => logger.error({ err }, "Lab reconciler error"));
    }
    // Every ~30 minutes (900 ticks × 2 s), starting shortly after boot
    if (config.PR_AUTO_CLOSE_HOURS > 0 && tick % 900 === 2) {
      await sweepStalePullRequests(pool, config).catch((err) => logger.error({ err }, "PR sweep error"));
    }
    try {
      const dispatched = await dispatchPendingOutbox(queues, config);
      if (dispatched > 0) logger.info({ dispatched }, "Outbox jobs dispatched");
    } catch (err) {
      logger.error({ err }, "Dispatcher error");
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

logger.info({ redis: config.REDIS_URL }, "Worker started");

dispatcherLoop().catch((err) => {
  logger.fatal({ err }, "Dispatcher crashed");
  process.exit(1);
});

async function shutdown() {
  logger.info("Worker shutting down...");
  await Promise.all([
    investigationWorker.close(),
    labWorker.close(),
    prWorker.close(),
    remediationWorker.close(),
  ]);
  await Promise.all([
    investigationQueue.close(),
    labQueue.close(),
    prQueue.close(),
    remediationQueue.close(),
  ]);
  await pool.end();
  process.exit(0);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
