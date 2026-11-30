/** Apply pending migrations: `pnpm db:migrate` (reads DATABASE_URL from env or the repo-root .env). */
import { createPool } from "../db/index.js";
import { loadEnv } from "../env.js";
import { runMigrations } from "./runner.js";

loadEnv();
const url = process.env["DATABASE_URL"];
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const pool = createPool(url);
try {
  await runMigrations(pool);
  console.log("Migrations up to date");
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
} finally {
  await pool.end();
}
