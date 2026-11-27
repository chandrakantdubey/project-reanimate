import type { FastifyInstance } from "fastify";
import { readFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
// dist/routes/replay.js → go up to dist/ → go up to apps/api/ → data/replay
const REPLAY_DIR = join(__dirname, "../../data/replay");

export async function registerReplayRoutes(app: FastifyInstance): Promise<void> {
  // GET /v1/replay/incidents/:slug
  app.get("/v1/replay/incidents/:slug", async (request, reply) => {
    const { slug } = request.params as { slug: string };

    // Validate slug — only allow known values
    if (!["scenario-a", "scenario-b"].includes(slug)) {
      return reply.status(404).send({
        type: "https://reanimate.dev/errors/not-found",
        title: "Not Found",
        status: 404,
        detail: `Replay recording '${slug}' not found`,
        traceId: request.id,
      });
    }

    const replayFile = join(REPLAY_DIR, `${slug}.json`);
    if (!existsSync(replayFile)) {
      return reply.status(404).send({
        type: "https://reanimate.dev/errors/not-found",
        title: "Not Found",
        status: 404,
        detail: `Replay recording '${slug}' has not been captured yet`,
        traceId: request.id,
      });
    }

    try {
      const recording = JSON.parse(readFileSync(replayFile, "utf-8"));
      // Ensure replay label is always present
      recording.replayLabel = "Recorded investigation — not live";
      return reply.status(200).send(recording);
    } catch {
      return reply.status(500).send({
        type: "https://reanimate.dev/errors/internal",
        title: "Internal Server Error",
        status: 500,
        traceId: request.id,
      });
    }
  });
}
