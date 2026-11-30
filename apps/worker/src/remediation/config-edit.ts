/**
 * Deterministic edits of the allowlisted checkout config file.
 *
 * The proposal, the verification run and the PR all call these functions on the
 * real file content at the pinned base SHA, so the diff hash is always computed
 * from the same bytes. No templates, no hardcoded values.
 */
import { createHash } from "crypto";

function keyPattern(key: string): RegExp {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error(`Invalid config key: ${key}`);
  // Matches:  const KEY = 800;   (optional export, any whitespace)
  return new RegExp(`^(\\s*(?:export\\s+)?const\\s+${key}\\s*=\\s*)(\\d+)(\\s*;)`, "gm");
}

/** Read a numeric config value. Throws unless the key is defined exactly once. */
export function readConfigValue(content: string, key: string): number {
  const matches = [...content.matchAll(keyPattern(key))];
  if (matches.length !== 1) {
    throw new Error(`Expected exactly one definition of ${key}, found ${matches.length}`);
  }
  return Number(matches[0]![2]);
}

/** Replace the value, refusing if the current value is not what the proposal expects. */
export function setConfigValue(
  content: string,
  key: string,
  expectedCurrent: number,
  proposed: number
): string {
  const current = readConfigValue(content, key);
  if (current !== expectedCurrent) {
    throw new Error(`${key} is ${current}, expected ${expectedCurrent} — base has drifted`);
  }
  return content.replace(keyPattern(key), `$1${proposed}$3`);
}

/** Minimal git-style unified diff for a single changed region (3 lines of context). */
export function unifiedDiff(path: string, before: string, after: string): string {
  // A trailing newline ends the last line; it is not an extra empty line (matches git)
  const toLines = (s: string) => (s.endsWith("\n") ? s.slice(0, -1) : s).split("\n");
  const a = toLines(before);
  const b = toLines(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  if (start === a.length && start === b.length) return "";
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--;
    endB--;
  }

  const ctx = 3;
  const from = Math.max(0, start - ctx);
  const toA = Math.min(a.length - 1, endA + ctx);
  const toB = Math.min(b.length - 1, endB + ctx);

  const lines: string[] = [];
  for (let i = from; i < start; i++) lines.push(` ${a[i]}`);
  for (let i = start; i <= endA; i++) lines.push(`-${a[i]}`);
  for (let i = start; i <= endB; i++) lines.push(`+${b[i]}`);
  for (let i = endA + 1; i <= toA; i++) lines.push(` ${a[i]}`);

  const lenA = toA - from + 1;
  const lenB = toB - from + 1;
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -${from + 1},${lenA} +${from + 1},${lenB} @@`,
    ...lines,
    "",
  ].join("\n");
}

export function diffHash(diff: string): string {
  return createHash("sha256").update(diff).digest("hex");
}

/** Files touched by a unified diff (from `diff --git` headers). */
export function filesInDiff(diff: string): string[] {
  return [...diff.matchAll(/^diff --git a\/(\S+) b\/\S+$/gm)].map((m) => m[1]!);
}
