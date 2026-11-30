#!/usr/bin/env node
/**
 * Kiro PreToolUse hook for shell commands.
 * If the command runs `git commit` or `git push`, block it (exit 2) when the staged
 * diff (commit) or the unpushed commits (push) contain any secret value from .env.
 * Never prints the secret itself. Any other command passes through (exit 0).
 */
import { existsSync, readFileSync } from "fs";
import { dirname, join, resolve } from "path";
import { execFileSync } from "child_process";

const root = resolve(dirname(new URL(import.meta.url).pathname), "../..");
let event = {};
try {
  event = JSON.parse(readFileSync(0, "utf-8") || "{}");
} catch {
  process.exit(0);
}
const command = JSON.stringify(event);
const isCommit = /git\b[^"]*\bcommit\b/.test(command);
const isPush = /git\b[^"]*\bpush\b/.test(command);
if (!isCommit && !isPush) process.exit(0);

const envFile = join(root, ".env");
if (!existsSync(envFile)) process.exit(0);
const secrets = readFileSync(envFile, "utf-8")
  .split("\n")
  .map((l) => /^(\w*(SECRET|KEY|TOKEN|PASSWORD)\w*)=(.+)$/.exec(l.trim()))
  .filter(Boolean)
  .map((m) => ({ name: m[1], value: m[3].trim() }))
  .filter((s) => s.value.length >= 12);

const git = (args) => {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf-8", maxBuffer: 50 * 1024 * 1024 });
  } catch {
    return "";
  }
};
const diff = (isCommit ? git(["diff", "--cached"]) : "") + (isPush ? git(["log", "-p", "@{upstream}..HEAD"]) : "");
const leaked = secrets.filter((s) => diff.includes(s.value)).map((s) => s.name);

if (leaked.length > 0) {
  console.error(`Blocked: the ${isCommit ? "staged diff" : "unpushed commits"} contain the value of ${leaked.join(", ")} from .env. Remove it before committing.`);
  process.exit(2);
}
process.exit(0);
