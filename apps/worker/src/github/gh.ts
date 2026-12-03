/**
 * Thin wrapper around the authenticated `gh` CLI.
 *
 * Auth comes from `gh auth login` on the host — no GitHub App and no token in .env.
 * Every call uses execFile (no shell), fixed argument lists and a timeout.
 * Repository and ref values are validated before use.
 */
import { execFile } from "child_process";
import { promisify } from "util";
import { writeFile, rm } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";
import { randomUUID } from "crypto";

const execFileAsync = promisify(execFile);

const REPO_RE = /^[\w.-]+\/[\w.-]+$/;
const REF_RE = /^[\w./-]+$/;
const SHA_RE = /^[0-9a-f]{40}$/;

function assertRepo(repo: string): void {
  if (!REPO_RE.test(repo)) throw new Error(`Invalid repository name: ${repo}`);
}
function assertRef(ref: string): void {
  if (!REF_RE.test(ref) || ref.includes("..")) throw new Error(`Invalid git ref: ${ref}`);
}
export function assertSha(sha: string): void {
  if (!SHA_RE.test(sha)) throw new Error(`Invalid commit SHA: ${sha}`);
}

async function gh(args: string[], timeoutMs = 20_000): Promise<string> {
  const { stdout } = await execFileAsync("gh", args, {
    timeout: timeoutMs,
    maxBuffer: 5 * 1024 * 1024,
  });
  return stdout;
}

async function ghJson<T>(args: string[], timeoutMs?: number): Promise<T> {
  const out = await gh(args, timeoutMs);
  return JSON.parse(out) as T;
}

/** True if the GitHub API answered 404 */
function isNotFound(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes("HTTP 404") || msg.includes("Not Found");
}

// ─── Refs and files ──────────────────────────────────────────────────────────

export async function getBranchHead(repo: string, branch: string): Promise<string> {
  assertRepo(repo);
  assertRef(branch);
  const sha = (await gh(["api", `repos/${repo}/commits/${branch}`, "--jq", ".sha"])).trim();
  assertSha(sha);
  return sha;
}

export interface RepoFile {
  content: string;
  /** Git blob SHA — required when updating the file through the contents API */
  blobSha: string;
}

export async function getFileAtRef(repo: string, path: string, ref: string): Promise<RepoFile> {
  assertRepo(repo);
  assertRef(ref);
  if (path.includes("..") || path.startsWith("/")) throw new Error(`Invalid path: ${path}`);
  const data = await ghJson<{ content: string; encoding: string; sha: string }>([
    "api",
    `repos/${repo}/contents/${path}?ref=${ref}`,
  ]);
  if (data.encoding !== "base64") throw new Error(`Unexpected encoding ${data.encoding}`);
  return { content: Buffer.from(data.content, "base64").toString("utf-8"), blobSha: data.sha };
}

export interface CompareFile {
  filename: string;
  status: string;
  patch?: string;
}

export async function compareCommits(
  repo: string,
  base: string,
  head: string
): Promise<{ files: CompareFile[]; htmlUrl: string }> {
  assertRepo(repo);
  assertRef(base);
  assertRef(head);
  const data = await ghJson<{ files?: CompareFile[]; html_url: string }>([
    "api",
    `repos/${repo}/compare/${base}...${head}`,
  ]);
  return { files: data.files ?? [], htmlUrl: data.html_url };
}

/** Create a branch at a commit. Returns false if it already exists. */
export async function createBranch(repo: string, branch: string, sha: string): Promise<boolean> {
  assertRepo(repo);
  assertRef(branch);
  assertSha(sha);
  try {
    await gh([
      "api", "-X", "POST", `repos/${repo}/git/refs`,
      "-f", `ref=refs/heads/${branch}`,
      "-f", `sha=${sha}`,
    ]);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("Reference already exists") || msg.includes("HTTP 422")) return false;
    throw err;
  }
}

/** Commit a full-file update to a branch through the contents API. Returns the new commit SHA. */
export async function putFile(
  repo: string,
  branch: string,
  path: string,
  content: string,
  currentBlobSha: string,
  message: string
): Promise<string> {
  assertRepo(repo);
  assertRef(branch);
  const data = await ghJson<{ commit: { sha: string } }>([
    "api", "-X", "PUT", `repos/${repo}/contents/${path}`,
    "-f", `message=${message}`,
    "-f", `content=${Buffer.from(content, "utf-8").toString("base64")}`,
    "-f", `sha=${currentBlobSha}`,
    "-f", `branch=${branch}`,
  ]);
  assertSha(data.commit.sha);
  return data.commit.sha;
}

// ─── Issues and pull requests ────────────────────────────────────────────────

export interface GhIssue {
  number: number;
  url: string;
}

/**
 * Find an open issue whose body carries `marker`, or create one.
 * The marker makes this idempotent across retries.
 */
export async function findOrCreateIssue(
  repo: string,
  marker: string,
  title: string,
  body: string,
  label: string
): Promise<GhIssue & { created: boolean }> {
  assertRepo(repo);
  const open = await ghJson<Array<{ number: number; url: string; body: string }>>([
    "issue", "list", "--repo", repo, "--state", "open", "--label", label,
    "--limit", "100", "--json", "number,url,body",
  ]);
  const existing = open.find((i) => i.body.includes(marker));
  if (existing) return { number: existing.number, url: existing.url, created: false };

  const url = (
    await withBodyFile(`${body}\n\n${marker}\n`, (bodyFile) =>
      gh(["issue", "create", "--repo", repo, "--title", title, "--body-file", bodyFile, "--label", label])
    )
  ).trim();
  return { number: parseNumberFromUrl(url), url, created: true };
}

export async function findOpenPrByHead(repo: string, head: string): Promise<GhIssue | null> {
  assertRepo(repo);
  assertRef(head);
  const prs = await ghJson<Array<{ number: number; url: string }>>([
    "pr", "list", "--repo", repo, "--head", head, "--state", "open",
    "--json", "number,url", "--limit", "1",
  ]);
  return prs[0] ?? null;
}

export async function createDraftPr(
  repo: string,
  base: string,
  head: string,
  title: string,
  body: string,
  label: string
): Promise<GhIssue> {
  assertRepo(repo);
  assertRef(base);
  assertRef(head);
  const url = (
    await withBodyFile(body, (bodyFile) =>
      gh([
        "pr", "create", "--repo", repo, "--base", base, "--head", head,
        "--title", title, "--body-file", bodyFile, "--draft", "--label", label,
      ], 30_000)
    )
  ).trim();
  return { number: parseNumberFromUrl(url), url };
}

export async function ensureLabel(repo: string, label: string, color: string, description: string): Promise<void> {
  assertRepo(repo);
  try {
    await gh(["label", "create", label, "--repo", repo, "--color", color, "--description", description]);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes("already exists")) throw err;
  }
}

export async function getPrState(repo: string, number: number): Promise<{ state: string; mergedAt: string | null }> {
  assertRepo(repo);
  if (!Number.isInteger(number) || number <= 0) throw new Error(`Invalid PR number: ${number}`);
  return ghJson<{ state: string; mergedAt: string | null }>([
    "pr", "view", String(number), "--repo", repo, "--json", "state,mergedAt",
  ]);
}

/** Close an unmerged PR and delete its head branch. Never merges. */
export async function closePr(repo: string, number: number, comment: string): Promise<void> {
  assertRepo(repo);
  if (!Number.isInteger(number) || number <= 0) throw new Error(`Invalid PR number: ${number}`);
  await gh(["pr", "close", String(number), "--repo", repo, "--comment", comment, "--delete-branch"], 30_000);
}

// ─── helpers ─────────────────────────────────────────────────────────────────

async function withBodyFile<T>(body: string, fn: (path: string) => Promise<T>): Promise<T> {
  const path = join(tmpdir(), `reanimate-gh-${randomUUID()}.md`);
  await writeFile(path, body, "utf-8");
  try {
    return await fn(path);
  } finally {
    await rm(path, { force: true }).catch(() => {});
  }
}

function parseNumberFromUrl(url: string): number {
  const m = url.match(/\/(?:pull|issues)\/(\d+)\s*$/);
  if (!m?.[1]) throw new Error(`Could not parse number from gh output: ${url}`);
  return Number(m[1]);
}

export { isNotFound };
