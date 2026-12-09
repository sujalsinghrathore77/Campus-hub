import type { Account, Database, Env } from "../types";
import { maintainWorkflow } from "../services/workflow";
import { assert } from "../http/errors";
export async function reminderStatus(db: Database, account: Account) {
  const row = await db
    .prepare(
      "SELECT data FROM maintenance_runs WHERE college_id=? ORDER BY ran_at DESC,id DESC LIMIT 1",
    )
    .bind(account.collegeId)
    .first<{ data: string }>();
  return row ? JSON.parse(row.data) : null;
}
export async function runReminderJob(db: Database, account: Account, env: Env) {
  assert(
    env.CAMPUS_MAINTENANCE_USER_ID === account.id,
    403,
    "PERMISSION",
    "This account is not the configured reminder-job principal.",
  );
  const active = await db
    .prepare(
      "SELECT 1 FROM college_memberships WHERE college_id=? AND user_id=? AND active=1",
    )
    .bind(account.collegeId, account.id)
    .first();
  assert(
    active,
    403,
    "PERMISSION",
    "The reminder-job account is no longer active.",
  );
  // MCP grants this principal one college; the internal Node cron is global.
  // Never expose the global maintenance counters through a college-scoped tool.
  const stats = await maintainWorkflow(db, account, env);
  const result = {
    runId: crypto.randomUUID(),
    ranAt: new Date(Date.now()).toISOString(),
    remindersCreated: stats.remindersCreated,
    holdsExpired: stats.holdsExpired,
  };
  await db
    .prepare(
      "INSERT INTO maintenance_runs(college_id,id,actor_id,ran_at,data) VALUES(?,?,?,?,?)",
    )
    .bind(
      account.collegeId,
      result.runId,
      account.id,
      result.ranAt,
      JSON.stringify(result),
    )
    .run();
  return result;
}
