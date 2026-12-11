import type { Account, Database, Snapshot, Statement } from "../types";
import { collections, rowId } from "./tables";
import type { CommunityState } from "../../src/data/models";
import { HttpError, assert } from "../http/errors";
function upsert(
  db: Database,
  collegeId: string,
  table: string,
  kind: string,
  row: Record<string, unknown>,
  revision: number,
): Statement {
  const fields: Record<string, unknown> = {
    college_id: collegeId,
    id: rowId(row, kind),
    created_at: row.createdAt ?? new Date().toISOString(),
    data: JSON.stringify(row),
  };
  if (kind === "event") {
    const d = row.details as Record<string, unknown>;
    Object.assign(fields, {
      club_id: d.clubId,
      author_id: d.authorId,
      status: d.status,
      created_at: d.publishedAt ?? d.createdAt,
    });
  } else {
    for (const [key, column] of Object.entries({
      userId: "user_id",
      eventId: "event_id",
      clubId: "club_id",
      questionId: "question_id",
      fromUserId: "from_user_id",
      toUserId: "to_user_id",
      blockedUserId: "blocked_user_id",
    }))
      if (key in row) fields[column] = row[key];
    if (table === "registrations")
      Object.assign(fields, { status: row.status, queue_order: revision });
  }
  const names = Object.keys(fields);
  const updates = names.filter(
    (n) => !["id", "college_id", "created_at", "queue_order"].includes(n),
  );
  if(kind==="event")updates.push("created_at");
  return db
    .prepare(
      `INSERT INTO ${table}(${names.join(",")}) VALUES(${names.map(() => "?").join(",")}) ON CONFLICT(college_id,id) DO UPDATE SET ${updates.map((n) => `${n}=excluded.${n}`).join(",")}`,
    )
    .bind(...Object.values(fields));
}
export function stateDiff(
  db: Database,
  before: Snapshot,
  after: CommunityState,
): Statement[] {
  const writes: Statement[] = [];
  for (const c of collections) {
    const old = before.state[c.key] as unknown as Record<string, unknown>[],
      next = after[c.key] as unknown as Record<string, unknown>[];
    const oldMap = new Map(old.map((r) => [rowId(r, c.kind), r])),
      nextMap = new Map(next.map((r) => [rowId(r, c.kind), r]));
    for (const [id, row] of nextMap)
      if (JSON.stringify(row) !== JSON.stringify(oldMap.get(id)))
        writes.push(
          upsert(
            db,
            before.collegeId,
            c.table,
            c.kind,
            row,
            before.revision + 1,
          ),
        );
    for (const id of oldMap.keys())
      if (!nextMap.has(id))
        writes.push(
          db
            .prepare(`DELETE FROM ${c.table} WHERE college_id=? AND id=?`)
            .bind(before.collegeId, id),
        );
  }
  return writes;
}
export async function commit(
  db: Database,
  snapshot: Snapshot,
  account: Account,
  requestId: string,
  fingerprint: string,
  result: unknown,
  writes: Statement[],
  operation: string,
) {
  assert(
    snapshot.directory.users.some((u) => u.id === account.id),
    403,
    "COLLEGE_ACCESS_REQUIRED",
    "Your college access is no longer active.",
  );
  const guard = crypto.randomUUID(),
    now = new Date().toISOString();
  await db.batch([
    ...(db.scopedCommunityWrite
      ? [
          db
            .prepare("UPDATE colleges SET revision=revision+1 WHERE id=?")
            .bind(account.collegeId),
        ]
      : [
          db
            .prepare(
              "INSERT INTO transaction_guards(id,college_id,expected_revision) VALUES(?,?,?)",
            )
            .bind(guard, account.collegeId, snapshot.revision),
        ]),
    ...writes,
    db
      .prepare(
        "INSERT INTO mutations(college_id,user_id,id,fingerprint,result,created_at) VALUES(?,?,?,?,?,?)",
      )
      .bind(
        account.collegeId,
        account.id,
        requestId,
        fingerprint,
        JSON.stringify(result ?? null),
        now,
      ),
    db
      .prepare(
        "INSERT INTO audit_records(id,college_id,user_id,operation,request_id,created_at) VALUES(?,?,?,?,?,?)",
      )
      .bind(
        crypto.randomUUID(),
        account.collegeId,
        account.id,
        operation,
        requestId,
        now,
      ),
    db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
  ]);
}
export async function priorMutation(
  db: Database,
  account: Account,
  id: string,
  fingerprint: string,
) {
  const found = await db
    .prepare(
      "SELECT fingerprint,result FROM mutations WHERE college_id=? AND user_id=? AND id=?",
    )
    .bind(account.collegeId, account.id, id)
    .first<{ fingerprint: string; result: string }>();
  if (found && found.fingerprint !== fingerprint)
    throw new HttpError(
      409,
      "IDEMPOTENCY_CONFLICT",
      "That request ID was already used for different input.",
    );
  return found ? { found: true, result: JSON.parse(found.result) } : null;
}
