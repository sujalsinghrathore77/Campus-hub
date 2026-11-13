import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Database, Result, Statement, Bucket } from "../types";
export class SqliteDatabase implements Database {
  readonly connection: DatabaseSync;
  private executions = new WeakMap<Statement, () => Result>();
  constructor(filename = ":memory:") {
    if (filename !== ":memory:")
      mkdirSync(dirname(filename), { recursive: true });
    this.connection = new DatabaseSync(filename);
    this.connection.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
  }
  prepare(sql: string): Statement {
    let values: unknown[] = [];
    const self = this;
    const statement: Statement = {
      bind(...args) {
        values = args;
        return statement;
      },
      async all<T>() {
        const results = self.connection
          .prepare(sql)
          .all(...(values as never[])) as T[];
        return { success: true, results, meta: { changes: 0 } };
      },
      async first<T>() {
        return (
          (self.connection.prepare(sql).get(...(values as never[])) as T) ??
          null
        );
      },
      async run() {
        const result = self.connection.prepare(sql).run(...(values as never[]));
        return {
          success: true,
          results: [],
          meta: { changes: Number(result.changes) },
        };
      },
    };
    this.executions.set(statement, () => ({
      success: true,
      results: this.connection
        .prepare(sql)
        .all(...(values as never[])) as Record<string, unknown>[],
      meta: { changes: 0 },
    }));
    return statement;
  }
  async batch<T>(statements: Statement[]): Promise<Result<T>[]> {
    this.connection.exec("BEGIN IMMEDIATE");
    try {
      const results = [];
      for (const stmt of statements)
        results.push(this.executions.get(stmt)!() as Result<T>);
      this.connection.exec("COMMIT");
      return results;
    } catch (e) {
      this.connection.exec("ROLLBACK");
      throw e;
    }
  }
  migrate(directory = "drizzle") {
    this.connection.exec(
      "CREATE TABLE IF NOT EXISTS local_schema_migrations(name TEXT PRIMARY KEY)",
    );
    for (const name of readdirSync(directory)
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      if (
        this.connection
          .prepare("SELECT 1 FROM local_schema_migrations WHERE name=?")
          .get(name)
      )
        continue;
      this.connection.exec("BEGIN");
      try {
        this.connection.exec(readFileSync(join(directory, name), "utf8"));
        this.connection
          .prepare("INSERT INTO local_schema_migrations(name) VALUES(?)")
          .run(name);
        this.connection.exec("COMMIT");
      } catch (e) {
        this.connection.exec("ROLLBACK");
        throw e;
      }
    }
  }
  close() {
    this.connection.close();
  }
}
export class MemoryBucket implements Bucket {
  data = new Map<string, Uint8Array>();
  fail = false;
  async put(key: string, body: ArrayBuffer | Uint8Array) {
    if (this.fail) throw new Error("storage unavailable");
    this.data.set(key, new Uint8Array(body));
  }
  async get(key: string) {
    const data = this.data.get(key);
    return data ? { arrayBuffer: async () => data.slice().buffer } : null;
  }
  async delete(key: string) {
    this.data.delete(key);
  }
}
