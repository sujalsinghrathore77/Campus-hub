import { Worker } from "node:worker_threads";
import { readFileSync, readdirSync } from "node:fs";
import { postgresSQL } from "../data/postgres/sql";
/** Test-only synchronous setup bridge: existing fixtures stay unchanged. No production use. */
export class PostgresSyncConnection {
  private worker: Worker;
  readonly schema = "test_" + crypto.randomUUID().replaceAll("-", "");
  constructor() {
    const connectionString = process.env.CAMPUS_TEST_POSTGRES_URL;
    if (!connectionString) throw new Error("CAMPUS_TEST_POSTGRES_URL required");
    const u = new URL(connectionString);
    if (
      !["127.0.0.1", "localhost"].includes(u.hostname) ||
      !["/campus_test", "/campus_test_scale"].includes(u.pathname)
    )
      throw new Error("Tests require isolated local campus_test");
    this.worker = new Worker(
      new URL("./postgres-sync-worker.mjs", import.meta.url),
      { workerData: { config: { connectionString }, schema: this.schema } },
    );
    this.call("CREATE SCHEMA " + this.schema);
    this.call("SET search_path TO " + this.schema + ",public");
  }
  private call(sql: string, values: unknown[] = []): any {
    const buffer = new SharedArrayBuffer(16 * 1024 * 1024),
      flag = new Int32Array(buffer, 0, 2);
    this.worker.postMessage({ sql, values, buffer });
    if (Atomics.wait(flag, 0, 0, 30000) === "timed-out")
      throw new Error("Postgres fixture worker timeout");
    const r = JSON.parse(
      Buffer.from(buffer, 8, Atomics.load(flag, 1)).toString(),
    );
    if (r.error) {
      if (r.code === "23505")
        throw new Error(
          "UNIQUE constraint failed: " +
            (r.constraint?.includes("mutations") ? "mutations" : r.constraint),
        );
      if (r.code === "23P01") throw new Error("SLOT_CONFLICT");
      throw new Error(r.error);
    }
    return r;
  }
  prepare(sql: string) {
    const q = postgresSQL(sql);
    return {
      all: (...v: unknown[]) => this.call(q, v).rows,
      get: (...v: unknown[]) => this.call(q, v).rows[0],
      run: (...v: unknown[]) => ({ changes: this.call(q, v).changes }),
    };
  }
  exec(sql: string) {
    if (sql.startsWith("PRAGMA")) return;
    const trigger =
      /CREATE TRIGGER (\w+) BEFORE INSERT ON (\w+)(?: WHEN json_extract\(NEW.data,'\$.action'\)='(\w+)')? BEGIN SELECT RAISE\(ABORT,'(\w+)'\); END;/.exec(
        sql,
      );
    if (trigger) {
      const [, name, table, action, error] = trigger;
      this.call(
        `CREATE FUNCTION ${name}_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${action ? `IF NEW.data::jsonb->>'action'='${action}' THEN` : ""} RAISE EXCEPTION '${error}'; ${action ? "END IF;" : ""} RETURN NEW; END $$; CREATE TRIGGER ${name} BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION ${name}_fn()`,
      );
      return;
    }
    const drop = /^DROP TRIGGER (\w+)$/.exec(sql);
    if (drop) {
      const table =
        drop[1] === "fail_notice"
          ? "booking_notices"
          : drop[1] === "fail_asset"
            ? "poster_assets"
            : "registrations";
      this.call(sql + " ON " + table);
      return;
    }
    this.call(postgresSQL(sql));
  }
  migrate() {
    for (const f of readdirSync("db/postgres")
      .filter((f) => f.endsWith(".sql"))
      .sort())
      this.call(readFileSync("db/postgres/" + f, "utf8"));
  }
  close() {
    this.call("DROP SCHEMA " + this.schema + " CASCADE");
    void this.worker.terminate();
  }
}
