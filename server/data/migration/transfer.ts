import { createHash } from "node:crypto";
import type { Database } from "../../types";
import type { PostgresDatabase } from "../postgres/database";
/** Dependency order; identifiers are fixed, never interpolated from an export. */
export const transferTables = [
  "colleges",
  "users",
  "college_domains",
  "invitations",
  "college_memberships",
  "clubs",
  "club_memberships",
  "venue_resources",
  "workflow_staff",
  "workflow_chains",
  "booking_requests",
  "resource_blocks",
  "events",
  "poster_assets",
  "poster_variants",
  "registrations",
  "interests",
  "saved_events",
  "follows",
  "questions",
  "moderation_reports",
  "event_updates",
  "notifications",
  "company_opt_ins",
  "connection_requests",
  "user_blocks",
  "volunteer_applications",
  "mutations",
  "audit_records",
  "booking_audit",
  "booking_notices",
  "maintenance_runs",
] as const;
export type ExportBundle = {
  format: 1;
  tables: Record<string, Record<string, unknown>[]>;
};
const canonical = (r: Record<string, unknown>) =>
  JSON.stringify(
    Object.fromEntries(
      Object.keys(r)
        .sort()
        .map((k) => [k, r[k]]),
    ),
  );
export function manifest(bundle: ExportBundle) {
  return Object.fromEntries(
    transferTables.map((t) => {
      const rows = bundle.tables[t];
      if (!Array.isArray(rows)) throw new Error("Missing table: " + t);
      return [
        t,
        {
          rows: rows.length,
          sha256: createHash("sha256")
            .update(rows.map(canonical).sort().join("\n"))
            .digest("hex"),
        },
      ];
    }),
  );
}
export async function exportDatabase(db: Database): Promise<ExportBundle> {
  const tables: ExportBundle["tables"] = {};
  for (const t of transferTables)
    tables[t] = (await db.prepare("SELECT * FROM " + t).all()).results;
  return { format: 1, tables };
}
/** Dry run writes nothing. Apply requires an already migrated EMPTY destination. Never resets/merges. */
export async function transfer(
  db: PostgresDatabase,
  bundle: ExportBundle,
  apply = false,
) {
  if (bundle.format !== 1) throw new Error("Unsupported export format");
  const expected = manifest(bundle);
  const columns = new Map<string, string[]>();
  for (const t of transferTables) {
    const r = await db.pool.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=$1",
      [t],
    );
    columns.set(
      t,
      r.rows.map((r) => r.column_name),
    );
    for (const row of bundle.tables[t])
      if (Object.keys(row).some((k) => !columns.get(t)!.includes(k)))
        throw new Error("Unknown export column in " + t);
    if (
      Number((await db.pool.query("SELECT count(*) n FROM " + t)).rows[0].n) > 0
    )
      throw new Error("Destination must be empty: " + t);
  }
  if (!apply) return { dryRun: true, expected };
  await db.transaction(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('campus-import'))");
    for (const t of transferTables)
      for (const row of bundle.tables[t]) {
        const keys = Object.keys(row);
        await c.query(
          `INSERT INTO ${t}(${keys.map((k) => '"' + k + '"').join(",")}) VALUES(${keys.map((_, i) => "$" + (i + 1)).join(",")})`,
          keys.map((k) => row[k]),
        );
      }
    // Revision triggers are operational; restore the source revision after importing assignments.
    for (const r of bundle.tables.colleges)
      await c.query("UPDATE colleges SET revision=$2 WHERE id=$1", [
        r.id,
        r.revision,
      ]);
    const actual: ExportBundle = { format: 1, tables: {} };
    for (const t of transferTables)
      actual.tables[t] = (await c.query("SELECT * FROM " + t)).rows;
    if (JSON.stringify(manifest(actual)) !== JSON.stringify(expected))
      throw new Error("Import checksum mismatch; transaction rolled back");
  });
  return { dryRun: false, verified: expected };
}
