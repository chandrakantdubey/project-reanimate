#!/usr/bin/env node
/**
 * Kiro PostFileSave hook: typecheck only the workspace package that owns the saved file.
 * Reads the hook event JSON from stdin and takes the first .ts/.tsx path in it.
 * Exit 0 always (informational): type errors are printed for the agent to act on.
 */
import { existsSync, readFileSync } from "fs";
import { dirname, join, resolve } from "path";
import { execFileSync } from "child_process";

const root = resolve(dirname(new URL(import.meta.url).pathname), "../..");
let input = "";
try {
  input = readFileSync(0, "utf-8");
} catch {
  // no stdin
}

function findTsPath(value) {
  if (typeof value === "string") return /\.(ts|tsx)$/.test(value) ? value : null;
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) {
      const hit = findTsPath(v);
      if (hit) return hit;
    }
  }
  return null;
}

let file = null;
try {
  file = findTsPath(JSON.parse(input || "{}"));
} catch {
  file = /\S+\.(ts|tsx)/.exec(input)?.[0] ?? null;
}
if (!file) process.exit(0);

let dir = dirname(resolve(root, file));
while (dir.startsWith(root) && !existsSync(join(dir, "tsconfig.json"))) dir = dirname(dir);
if (!dir.startsWith(root) || dir === root) process.exit(0);

try {
  execFileSync(join(root, "node_modules/.bin/tsc"), ["--noEmit", "-p", dir], { stdio: "pipe", timeout: 60_000 });
  console.log(`typecheck ok: ${dir.slice(root.length + 1)}`);
} catch (err) {
  const out = `${err.stdout ?? ""}${err.stderr ?? ""}`.split("\n").slice(0, 20).join("\n");
  console.log(`typecheck errors in ${dir.slice(root.length + 1)}:\n${out}`);
}
