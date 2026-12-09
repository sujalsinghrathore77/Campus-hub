import { PostgresDatabase } from "./database";
import { postgresRuntime } from "./runtime";
import { migratePostgres } from "./migrate";
/** Secret-backed runtime selection; never called from a client route or the Sites Worker. */
export async function connectPostgres(
  settings: Record<string, string | undefined>,
) {
  if (settings.CAMPUS_DATABASE_PROVIDER !== "postgres")
    throw new Error("Explicit server provider selection required");
  const connectionString = settings.CAMPUS_DATABASE_URL;
  if (!connectionString) throw new Error("CAMPUS_DATABASE_URL is required");
  const url = new URL(connectionString),
    local = ["127.0.0.1", "localhost"].includes(url.hostname);
  if (!local && settings.CAMPUS_DATABASE_TLS !== "verify-full")
    throw new Error("Hosted Postgres requires verified TLS");
  const max = Number(settings.CAMPUS_DATABASE_POOL_MAX ?? 10);
  if (!Number.isInteger(max) || max < 1 || max > 50)
    throw new Error(
      "Pool must be 1–50 per instance; budget all instances against provider limits",
    );
  const guard = settings.CAMPUS_COMMUNITY_GUARD ?? "event";
  if (!["college", "event"].includes(guard))
    throw new Error("Invalid community guard configuration");
  const db = new PostgresDatabase({
    communityGuard: guard as "college" | "event",
    connectionString,
    max,
    ...(!local ? { ssl: { rejectUnauthorized: true } } : {}),
  });
  try {
    await db.pool.query("SELECT 1");
    if (settings.CAMPUS_RUN_MIGRATIONS === "1") await migratePostgres(db);
    return { DB: db, DATA: postgresRuntime(db), close: () => db.close() };
  } catch (e) {
    await db.close();
    throw e;
  }
}
