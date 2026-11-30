import { Worker as BullWorker, Queue } from "bullmq";
import pino from "pino";
import { runMigrations, getPool, checkConnection } from "@reanimate/core";
import { loadWorkerConfig } from "./config.js";
import { runInvestigateJob, InvestigateJobData } from "./jobs/investigate.js";
import { dispatchPendingOutbox } from "./dispatcher.js";import { runLabJob, LabJobData } from "./jobs/lab.js";
import { runPrJob, PrJobData } from "./jobs/pr.js";
import { runRemediationJob, RemediationJobData } from "./jobs/remediation.js";

const logger = pino({
  name: "worker",
  level: process.env["LOG_LEVEL"] ?? "info",
  ...(process.env["NODE_ENV"] === "development"
    ? { transport: { target: "pino-pretty" } }
    : {}),
});

const config = loadWorkerConfig();

// Verify database
const pool = getPool();
if (!(await checkConnection(pool))) {
  logger.error("Cannot connect to database — exiting");
  process.exit(1);
}

// Run migrations
try {
  await runMigrations(pool);
  logger.info("Database migrations complete");
} catch (err) {
  logger.error({ err }, "Migration failed");
  process.exit(1);
}

// ─── BullMQ setup ─────────────────────────────────────────────────────────────

const connection = {
  url: config.REDIS_URL,
};

const investigationQueue = new Queue("investigation", { connection });
const labQueue = new Queue("lab", { connection });
const prQueue = new Queue("pull-requests", { connection });
const remediationQueue = new Queue("remediation", { connection });

// ─── Job handlers ─────────────────────────────────────────────────────────────

const investigationWorker = new BullWorker<InvestigateJobData>(
  "investigation",
  async (job) => {
    logger.info({ jobId: job.id, data: job.data }, "Processing investigation job");
    await runInvestigateJob(job.data, pool, config);
  },
  {
    connection,
    concurrency: 2,
    lockDuration: 120_000, // 2-minute lease per job
  }
);

const labWorker = new BullWorker<LabJobData>(
  "lab",
  async (job) => {
    logger.info({ jobId: job.id, data: job.data }, "Processing lab job");
    await runLabJob(job.data, pool, config);
  },
  {
    connection,
    concurrency: 1, // Serialized — one active lab run
  }
);

const prWorker = new BullWorker<PrJobData>(
  "pull-requests",
  async (job) => {
    logger.info({ jobId: job.id, data: job.data }, "Processing PR job");
    await runPrJob(job.data, pool, config);
  },
  {
    connection,
    concurrency: 1,
  }
);

const remediationWorker = new BullWorker<RemediationJobData>(
  "remediation",
  async (job) => {
    logger.info({ jobId: job.id, data: job.data }, "Processing remediation verification job");
    await runRemediationJob(job.data, pool);
  },
  {
    connection,
    concurrency: 1,
  }
);

// Worker error handling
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

  while (true) {
    try {
      const dispatched = await dispatchPendingOutbox(queues, config);
      if (dispatched > 0) {
        logger.info({ dispatched }, "Outbox jobs dispatched");
      }
    } catch (err) {
      logger.error({ err }, "Dispatcher error");
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

// ─── Start ───────────────────────────────────────────────────────────────────

logger.info({ db: "connected", redis: config.REDIS_URL }, "Worker started");

dispatcherLoop().catch((err) => {
  logger.fatal({ err }, "Dispatcher crashed");
  process.exit(1);
});

// Graceful shutdown
async function shutdown() {
  logger.info("Worker shutting down...");
  await investigationWorker.close();
  await labWorker.close();
  await prWorker.close();
  await remediationWorker.close();
  await investigationQueue.close();
  await labQueue.close();
  await prQueue.close();
  await remediationQueue.close();
  await pool.end();
  process.exit(0);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
