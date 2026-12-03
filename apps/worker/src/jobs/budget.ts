import type { Pool } from "@reanimate/core";

/**
 * Rolling 24h model token use across all investigations.
 * A budget of 0 disables the check.
 */
export async function dailyTokenBudget(
  pool: Pick<Pool, "query">,
  budget: number
): Promise<{ exceeded: boolean; spent: number }> {
  if (budget <= 0) return { exceeded: false, spent: 0 };
  const used = await pool.query<{ n: string }>(
    `SELECT COALESCE(SUM(COALESCE(prompt_tokens, 0) + COALESCE(completion_tokens, 0)), 0)::text AS n
     FROM investigations WHERE created_at > now() - interval '24 hours'`
  );
  const spent = Number(used.rows[0]?.n ?? 0);
  return { exceeded: spent >= budget, spent };
}
