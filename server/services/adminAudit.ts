import type { Account, Database } from "../types";
import { assert } from "../http/errors";
import { superAdmin } from "./accounts";

// Explicit allowlist: credentials, tokens, device/location evidence and email
// addresses are never copied into the export or detail response.
const safeKeys = new Set([
  "category",
  "affectedCount",
  "profile",
  "before",
  "after",
  "reviewer",
  "name",
  "department",
  "shortName",
  "type",
  "capacity",
  "opens",
  "closes",
  "minimumMinutes",
  "maximumMinutes",
  "advanceMinutes",
  "status",
  "domains",
  "departments",
  "semesters",
  "start",
  "end",
  "horizonDays",
  "expiryDays",
  "reminderMinutes",
  "maximumRequestMinutes",
  "version",
  "steps",
  "role",
  "label",
  "position",
  "archived",
  "from",
  "to",
  "outcome",
]);
export function masked(value: unknown): unknown {
  if (Array.isArray(value)) return value.slice(0, 100).map(masked);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => safeKeys.has(key))
        .map(([key, val]) => [key, masked(val)]),
    );
  return typeof value === "string"
    ? value
        .replace(
          /(password|secret|token|api[_ -]?key)\s*[:=]\s*\S+/gi,
          "[hidden]",
        )
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email hidden]")
    : value;
}
function filters(q: URLSearchParams) {
  const conditions = ["college_id=?"],
    values: string[] = [];
  for (const [param, column] of [
    ["actor", "actor_id"],
    ["action", "operation"],
    ["entity", "subject_id"],
  ] as const) {
    const value = q.get(param);
    if (value) {
      assert(value.length <= 160, 400, "VALIDATION", "Filter is too long.");
      conditions.push(column + "=?");
      values.push(value);
    }
  }
  assert(
    !q.get("from") || !q.get("to") || q.get("from")! <= q.get("to")!,
    400,
    "VALIDATION",
    "End date must follow start date.",
  );
  for (const [param, op] of [
    ["from", ">="],
    ["to", "<="],
  ] as const) {
    const value = q.get(param);
    if (value) {
      assert(
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
          !Number.isNaN(Date.parse(value)) &&
          new Date(value).toISOString().slice(0, 10) === value,
        400,
        "VALIDATION",
        "Choose a valid date.",
      );
      conditions.push("created_at" + op + "?");
      values.push(
        new Date(
          value +
            (param === "from" ? "T00:00:00+05:30" : "T23:59:59.999+05:30"),
        ).toISOString(),
      );
    }
  }
  // Stored timestamps are UTC ISO; convert IST boundaries before string comparison.
  return { where: conditions.join(" AND "), values };
}
export async function auditPage(
  db: Database,
  a: Account,
  q: URLSearchParams,
  limit = 20,
) {
  await superAdmin(db, a);
  const f = filters(q),
    cursor = q.get("cursor") || "";
  assert(cursor.length <= 500, 400, "CURSOR", "Invalid cursor.");
  const [date, id] = cursor
    ? [cursor.split("|")[0], cursor.slice(cursor.indexOf("|") + 1)]
    : ["~", ""];
  const rows = (
    await db
      .prepare(
        "SELECT id,actor_id,subject_id,operation,reason,created_at,data FROM administration_audit WHERE " +
          f.where +
          " AND (created_at<? OR (created_at=? AND id>?)) ORDER BY created_at DESC,id LIMIT ?",
      )
      .bind(a.collegeId, ...f.values, date, date, id, Math.min(101, limit + 1))
      .all<{
        id: string;
        actor_id: string;
        subject_id: string;
        operation: string;
        reason: string;
        created_at: string;
        data: string;
      }>()
  ).results;
  return {
    items: rows.slice(0, limit).map((r) => ({
      ...r,
      actor_id: masked(r.actor_id),
      subject_id: masked(r.subject_id),
      reason: masked(r.reason),
      data: masked(JSON.parse(String(r.data))),
    })),
    next:
      rows.length > limit
        ? rows[limit - 1].created_at + "|" + rows[limit - 1].id
        : null,
  };
}
const cell = (v: unknown) =>
  '"' +
  String(v ?? "")
    .replace(/^\s*[=+@-]/, "'$&")
    .replaceAll('"', '""') +
  '"';
export async function auditCsv(db: Database, a: Account, q: URLSearchParams) {
  await superAdmin(db, a);
  filters(q);
  const query = new URLSearchParams(q);
  query.delete("cursor");
  let count = 0,
    ended = false,
    header = false;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (!header) {
          controller.enqueue(
            encoder.encode("ID,Actor,Entity,Action,Reason,Date,Changes\r\n"),
          );
          header = true;
          return;
        }
        if (ended || count >= 5000) {
          controller.close();
          return;
        }
        const page = await auditPage(db, a, query, Math.min(100, 5000 - count));
        controller.enqueue(
          encoder.encode(
            page.items
              .map((r) =>
                [
                  r.id,
                  r.actor_id,
                  r.subject_id,
                  r.operation,
                  r.reason,
                  r.created_at,
                  JSON.stringify(r.data),
                ]
                  .map(cell)
                  .join(","),
              )
              .join("\r\n") + (page.items.length ? "\r\n" : ""),
          ),
        );
        count += page.items.length;
        if (page.next) query.set("cursor", page.next);
        else ended = true;
      } catch (error) {
        controller.error(error);
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="campusevent-audit.csv"',
      "Cache-Control": "no-store",
      "X-Export-Limit": "5000",
    },
  });
}
