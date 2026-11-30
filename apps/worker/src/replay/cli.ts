/**
 * CLI: capture a replay recording for a completed incident.
 *
 * Usage:
 *   node dist/replay/cli.js <incidentId> <slug> "<title>" "<description>"
 *
 * slug must be "scenario-a" or "scenario-b"
 */

import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { getPool, loadEnv } from "@reanimate/core";

loadEnv();
import { captureReplayRecording } from "./capture.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPLAY_DIR = join(__dirname, "../../../api/data/replay");

async function main() {
  const [, , incidentId, slug, title, description] = process.argv;

  if (!incidentId || !slug || !title || !description) {
    console.error("Usage: node dist/replay/cli.js <incidentId> <slug> <title> <description>");
    console.error('  slug: "scenario-a" or "scenario-b"');
    process.exit(1);
  }

  if (!["scenario-a", "scenario-b"].includes(slug)) {
    console.error('slug must be "scenario-a" or "scenario-b"');
    process.exit(1);
  }

  const pool = getPool();

  try {
    await captureReplayRecording(
      pool,
      incidentId,
      slug as "scenario-a" | "scenario-b",
      title,
      description,
      REPLAY_DIR
    );
    console.log(`✓ Replay captured: ${REPLAY_DIR}/${slug}.json`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Capture failed:", err);
  process.exit(1);
});
