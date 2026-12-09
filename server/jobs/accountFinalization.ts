import type { Database } from "../types";
/** Access/PII removal is immediate; bounded finalisation only advances the retained tombstone. */
export async function finalizeDeletedAccounts(db: Database, limit = 100) {
  const result = await db
    .prepare(
      "UPDATE account_deletions SET state='finalized' WHERE user_id IN(SELECT user_id FROM account_deletions WHERE state='deleted' AND finalize_at<=? ORDER BY finalize_at,user_id LIMIT ?)",
    )
    .bind(new Date().toISOString(), Math.max(1, Math.min(100, limit)))
    .run();
  return { finalized: result.meta.changes ?? 0 };
}
