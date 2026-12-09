import { DatabaseSync } from "node:sqlite";
import { readFile, writeFile } from "node:fs/promises";
import { PostgresDatabase } from "../data/postgres/database";
import {
  transferTables,
  transfer,
  type ExportBundle,
} from "../data/migration/transfer";
// Offline export only. No Sites/D1 network credentials or automatic production export.
const [command, path] = process.argv.slice(2);
if (!path)
  throw new Error(
    "Usage: export LOCAL_SQLITE_FILE | dry-run EXPORT_JSON | apply EXPORT_JSON",
  );
if (command === "export") {
  const source = new DatabaseSync(path, { readOnly: true });
  try {
    const bundle: ExportBundle = { format: 1, tables: {} };
    for (const t of transferTables)
      bundle.tables[t] = source.prepare("SELECT * FROM " + t).all();
    const file = path + ".campus-export.json";
    await writeFile(file, JSON.stringify(bundle), { mode: 0o600, flag: "wx" });
    console.log("Offline export written; protect it like a database backup.");
  } finally {
    source.close();
  }
} else {
  if (!["dry-run", "apply"].includes(command))
    throw new Error("Unknown transfer command");
  const connectionString = process.env.CAMPUS_MIGRATION_TARGET_URL;
  if (!connectionString)
    throw new Error("CAMPUS_MIGRATION_TARGET_URL required");
  const url = new URL(connectionString),
    local = ["127.0.0.1", "localhost"].includes(url.hostname);
  if (!local && process.env.CAMPUS_CUTOVER_APPROVED !== "yes")
    throw new Error(
      "Hosted migration disabled pending explicit owner go-ahead and cutover checklist",
    );
  if (!local && process.env.CAMPUS_DATABASE_TLS !== "verify-full")
    throw new Error("Verified TLS required");
  const db = new PostgresDatabase({
    connectionString,
    max: 1,
    ...(!local ? { ssl: { rejectUnauthorized: true } } : {}),
  });
  try {
    const bundle = JSON.parse(await readFile(path, "utf8")) as ExportBundle;
    console.log(
      JSON.stringify(await transfer(db, bundle, command === "apply")),
    );
  } finally {
    await db.close();
  }
}
