import pg from "pg";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFile } from "node:fs/promises";
const exec = promisify(execFile),
  url = new URL(
    process.env.CAMPUS_TEST_POSTGRES_URL ??
      "postgres://campus_test:isolated-development-only@127.0.0.1:55432/campus_test_scale",
  );
if (
  !["127.0.0.1", "localhost"].includes(url.hostname) ||
  !["/campus_test", "/campus_test_scale"].includes(url.pathname)
)
  throw new Error("Isolated local recovery database required");
const env = {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port,
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: url.pathname.slice(1),
  },
  bin = process.env.CAMPUS_PG_BIN ?? "/opt/homebrew/opt/postgresql@17/bin/";
const source = new pg.Client({ connectionString: url.href });
await source.connect();
const schema = (
  await source.query(
    "SELECT nspname FROM pg_namespace WHERE nspname LIKE 'scale_load_%' ORDER BY oid DESC LIMIT 1",
  )
).rows[0]?.nspname;
if (!/^scale_load_[a-f0-9]+$/.test(schema))
  throw new Error("Run the synthetic load first");
const destination = "campus_restore_" + crypto.randomUUID().replaceAll("-", ""),
  file = "../scale-milestone/synthetic-backup.dump";
const t = performance.now();
await exec(
  bin + "pg_dump",
  ["--format=custom", "--schema=" + schema, "--file=" + file],
  { env, maxBuffer: 1024 * 1024 },
);
const backupMs = performance.now() - t;
await source.query("CREATE DATABASE " + destination);
const destUrl = new URL(url);
destUrl.pathname = "/" + destination;
const dest = new pg.Client({ connectionString: destUrl.href });
await dest.connect();
let result;
try {
  await dest.query("CREATE EXTENSION btree_gist WITH SCHEMA public");
  const t = performance.now();
  await exec(
    bin + "pg_restore",
    ["--exit-on-error", "--dbname=" + destination, file],
    { env, maxBuffer: 1024 * 1024 },
  );
  const restoreMs = performance.now() - t;
  const tables = (
    await source.query(
      "SELECT tablename FROM pg_tables WHERE schemaname=$1 ORDER BY tablename",
      [schema],
    )
  ).rows.map((r) => r.tablename);
  const verified = [];
  for (const table of tables) {
    if (!/^[a-z_]+$/.test(table)) throw new Error("Unexpected table");
    const sql = `SELECT count(*)::text n,md5(COALESCE(string_agg(md5(row_to_json(t)::text),'' ORDER BY md5(row_to_json(t)::text)),'')) checksum FROM ${schema}.${table} t`;
    const a = (await source.query(sql)).rows[0],
      b = (await dest.query(sql)).rows[0];
    if (JSON.stringify(a) !== JSON.stringify(b))
      throw new Error("Restore mismatch: " + table);
    verified.push({ table, ...a });
  }
  await dest.query("SET search_path TO " + schema + ",public");
  const readClient = new pg.Client({ connectionString: destUrl.href });
  await readClient.connect();
  await readClient.query("SET search_path TO " + schema + ",public");
  let reads = 0,
    stop = false;
  const readers = (async () => {
    while (!stop) {
      await readClient.query(
        "SELECT data FROM events WHERE college_id='c1' AND status='published' ORDER BY created_at DESC,id LIMIT 20",
      );
      reads++;
    }
  })();
  try {
    await dest.query("ALTER TABLE events ADD COLUMN migration_probe text");
    await dest.query(
      "CREATE INDEX CONCURRENTLY migration_probe_idx ON events(migration_probe)",
    );
    let updated = 0;
    while (true) {
      const r = await dest.query(
        "WITH chunk AS(SELECT college_id,id FROM events WHERE migration_probe IS NULL LIMIT 5000) UPDATE events e SET migration_probe='v2' FROM chunk c WHERE e.college_id=c.college_id AND e.id=c.id",
      );
      updated += r.rowCount ?? 0;
      if (!r.rowCount) break;
    }
    await dest.query("UPDATE events SET migration_probe='v2' WHERE id='hot'");
    const old = await readClient.query(
      "SELECT data FROM events WHERE id='hot'",
    );
    if (!old.rowCount) throw new Error("Old reader failed");
    await dest.query("DROP INDEX CONCURRENTLY migration_probe_idx");
    await dest.query("ALTER TABLE events DROP COLUMN migration_probe");
    result = {
      backupMs,
      restoreMs,
      verified,
      expandContract: { updated, oldVersionReads: reads, errors: 0 },
      scope:
        "Synthetic container database only; no real/hosted restore or production downtime proven",
      restoreDatabase: destination,
    };
  } finally {
    stop = true;
    await readers;
    await readClient.end();
  }
  await writeFile(
    "../scale-milestone/recovery.json",
    JSON.stringify(result, null, 2),
  );
  console.log(JSON.stringify(result));
} finally {
  await dest.end();
  await source.end();
}
