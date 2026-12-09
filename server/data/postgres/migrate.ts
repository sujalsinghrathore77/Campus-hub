import { readFile, readdir } from "node:fs/promises";
import type { PostgresDatabase } from "./database";
export async function migratePostgres(db: PostgresDatabase) {
  await db.pool.query(
    "CREATE TABLE IF NOT EXISTS campus_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
  );
  for (const f of (await readdir("db/postgres"))
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    await db.transaction(async (c) => {
      await c.query(
        "SELECT pg_advisory_xact_lock(hashtext('campus-migrations'))",
      );
      if (
        (await c.query("SELECT 1 FROM campus_migrations WHERE name=$1", [f]))
          .rowCount
      )
        return;
      await c.query(await readFile("db/postgres/" + f, "utf8"));
      await c.query("INSERT INTO campus_migrations(name) VALUES($1)", [f]);
    });
  }
}
