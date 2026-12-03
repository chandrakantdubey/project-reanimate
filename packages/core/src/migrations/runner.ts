import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import type { Pool } from "pg";

const __dirname = dirname(fileURLToPath(import.meta.url));

const MIGRATIONS: Array<{ version: number; name: string; file: string }> = [
  { version: 1, name: "initial_schema", file: "001_initial_schema.sql" },
  { version: 2, name: "lab_traffic", file: "002_lab_traffic.sql" },
  { version: 3, name: "investigation_audit", file: "003_investigation_audit.sql" },
  { version: 4, name: "auth", file: "004_auth.sql" },
];

export async function runMigrations(pool: Pool): Promise<void> {
  // Create migration tracking table
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  // Find applied migrations
  const result = await pool.query<{ version: number }>(
    "SELECT version FROM schema_migrations ORDER BY version"
  );
  const applied = new Set(result.rows.map((r) => r.version));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) {
      continue;
    }

    const sql = readFileSync(join(__dirname, migration.file), "utf-8");
    console.log(`Applying migration ${migration.version}: ${migration.name}`);

    await pool.query("BEGIN");
    try {
      await pool.query(sql);
      await pool.query(
        "INSERT INTO schema_migrations (version, name) VALUES ($1, $2)",
        [migration.version, migration.name]
      );
      await pool.query("COMMIT");
      console.log(`Migration ${migration.version} applied successfully`);
    } catch (err) {
      await pool.query("ROLLBACK");
      throw new Error(
        `Migration ${migration.version} failed: ${err instanceof Error ? err.message : String(err)}`,
        { cause: err }
      );
    }
  }
}
