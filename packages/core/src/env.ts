import { existsSync } from "fs";
import { dirname, join, resolve } from "path";

/**
 * Load the repository-root .env into process.env (Node's built-in loader).
 * Variables already set in the environment win, so per-run overrides still work.
 * Walks up from the start directory until it finds a .env or reaches the filesystem root.
 * Returns the path that was loaded, or null if none was found.
 */
export function loadEnv(startDir: string = process.cwd()): string | null {
  let dir = resolve(startDir);
  for (;;) {
    const candidate = join(dir, ".env");
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      return candidate;
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}
