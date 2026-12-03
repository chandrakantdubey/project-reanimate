import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../github/gh.js", () => ({
  getPrState: vi.fn(),
  closePr: vi.fn(),
}));
import { getPrState, closePr } from "../github/gh.js";
import { dailyTokenBudget } from "../jobs/budget.js";
import { sweepStalePullRequests } from "../jobs/pr-sweep.js";
import type { WorkerConfig } from "../config.js";

/** Minimal pool double: answers queries in order and records them */
function fakePool(answers: Array<{ rows: unknown[]; rowCount?: number }>) {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  return {
    calls,
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      return answers.shift() ?? { rows: [], rowCount: 0 };
    }),
  };
}

describe("daily token budget", () => {
  it("is disabled at 0 and never queries", async () => {
    const pool = fakePool([]);
    expect(await dailyTokenBudget(pool as never, 0)).toEqual({ exceeded: false, spent: 0 });
    expect(pool.query).not.toHaveBeenCalled();
  });
  it("blocks once spend reaches the budget", async () => {
    expect((await dailyTokenBudget(fakePool([{ rows: [{ n: "299999" }] }]) as never, 300000)).exceeded).toBe(false);
    expect((await dailyTokenBudget(fakePool([{ rows: [{ n: "300000" }] }]) as never, 300000)).exceeded).toBe(true);
  });
});

describe("stale PR sweep", () => {
  const config = { PR_AUTO_CLOSE_HOURS: 24 } as WorkerConfig;
  beforeEach(() => vi.mocked(closePr).mockReset());

  it("closes an open unmerged PR and marks the proposal stale", async () => {
    vi.mocked(getPrState).mockResolvedValue({ state: "OPEN", mergedAt: null });
    const pool = fakePool([
      { rows: [{ proposal_id: "p1", repo: "o/r", number: 7 }] },
      { rows: [], rowCount: 1 }, // UPDATE … stale
      { rows: [] }, // audit
    ]);
    expect(await sweepStalePullRequests(pool as never, config)).toBe(1);
    expect(closePr).toHaveBeenCalledWith("o/r", 7, expect.stringContaining("Nothing was merged"));
    expect(pool.calls[0]!.params).toEqual([24]);
    expect(pool.calls[1]!.sql).toContain("state = 'stale'");
    expect(pool.calls[2]!.sql).toContain("pr_auto_closed");
  });

  it("leaves merged PRs alone", async () => {
    vi.mocked(getPrState).mockResolvedValue({ state: "MERGED", mergedAt: "2026-12-01T00:00:00Z" });
    const pool = fakePool([{ rows: [{ proposal_id: "p1", repo: "o/r", number: 8 }] }]);
    expect(await sweepStalePullRequests(pool as never, config)).toBe(0);
    expect(closePr).not.toHaveBeenCalled();
    expect(pool.calls).toHaveLength(1);
  });

  it("keeps going when GitHub fails for one PR", async () => {
    vi.mocked(getPrState).mockRejectedValueOnce(new Error("HTTP 502")).mockResolvedValueOnce({ state: "OPEN", mergedAt: null });
    const pool = fakePool([
      { rows: [{ proposal_id: "a", repo: "o/r", number: 1 }, { proposal_id: "b", repo: "o/r", number: 2 }] },
      { rows: [], rowCount: 1 },
      { rows: [] },
    ]);
    expect(await sweepStalePullRequests(pool as never, config)).toBe(1);
    expect(closePr).toHaveBeenCalledTimes(1);
  });
});
