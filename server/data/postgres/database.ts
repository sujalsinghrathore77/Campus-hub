import pg from "pg";
import { HttpError } from "../../http/errors";
pg.types.setTypeParser(20, (value) => {
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : value;
});
import type { Database, Result, Statement } from "../../types";
import { postgresSQL } from "./sql";
export function pgError(error: unknown): never {
  const e = error as { code?: string; message: string; constraint?: string };
  if (e.code === "23505")
    throw new Error(
      `UNIQUE constraint failed: ${e.constraint?.includes("mutations") ? "mutations" : e.constraint} ${e.message}`,
    );
  if (e.code === "23P01" || /SLOT_CONFLICT/.test(e.message))
    throw new HttpError(
      409,
      "SLOT_CONFLICT",
      "This period is held, confirmed or blocked. Refresh availability.",
    );
  if (/timeout.*connect|Connection terminated/i.test(e.message))
    throw new HttpError(
      503,
      "UNAVAILABLE",
      "The database is unavailable or busy. Retry with the same request key.",
    );
  if (
    [
      "08P01","08000","08003","08006","ECONNREFUSED",
      "ECONNRESET",
      "ETIMEDOUT",
      "57P01",
      "53300",
      "57014",
      "55P03",
      "40P01",
      "40001",
    ].includes(e.code ?? "")
  )
    throw new HttpError(
      503,
      "UNAVAILABLE",
      "The database is unavailable or busy. Retry with the same request key.",
    );
  throw error;
}
export class PostgresDatabase implements Database {
  readonly dialect = "postgres";
  readonly pool: pg.Pool;
  private statements = new WeakMap<
    Statement,
    { sql: string; values: unknown[] }
  >();
  constructor(config: pg.PoolConfig) {
    this.pool = new pg.Pool({
      max: 20,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
      ...config,
    });
    // pg emits idle/late socket failures outside a query promise. Record them;
    // in-flight query rejections still propagate through the typed API error path.
    this.pool.on('error', error => console.error(JSON.stringify({operation:'database_pool',code:(error as {code?:string}).code??'CONNECTION_LOST',errorType:error.name})));
    this.pool.on('connect', client => client.on('error', error => console.error(JSON.stringify({operation:'database_connection',code:(error as {code?:string}).code??'CONNECTION_LOST',errorType:error.name}))));
  }
  prepare(sql: string): Statement {
    const spec = { sql: postgresSQL(sql), values: [] as unknown[] };
    const exec = async () => {
      try {
        const r = await this.pool.query(spec.sql, spec.values);
        return {
          success: true,
          results: r.rows,
          meta: { changes: r.rowCount ?? 0 },
        };
      } catch (e) {
        return pgError(e);
      }
    };
    const stmt: Statement = {
      bind(...v) {
        spec.values = v;
        return stmt;
      },
      all: exec as Statement["all"],
      first: async <T>() => ((await exec()).results[0] as T) ?? null,
      run: exec,
    };
    this.statements.set(stmt, spec);
    return stmt;
  }
  async batch<T>(statements: Statement[]): Promise<Result<T>[]> {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      const out = [];
      for (const stmt of statements) {
        const s = this.statements.get(stmt);
        if (!s) throw new Error("Statement belongs to another adapter");
        const r = await c.query(s.sql, s.values);
        out.push({
          success: true,
          results: r.rows as T[],
          meta: { changes: r.rowCount ?? 0 },
        });
      }
      await c.query("COMMIT");
      return out;
    } catch (e) {
      await c.query("ROLLBACK");
      return pgError(e);
    } finally {
      c.release();
    }
  }
  async transaction<T>(fn: (client: pg.PoolClient) => Promise<T>) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        "SET LOCAL statement_timeout='15s'; SET LOCAL lock_timeout='10s'",
      );
      const v = await fn(c);
      await c.query("COMMIT");
      return v;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      return pgError(e);
    } finally {
      c.release();
    }
  }
  close() {
    return this.pool.end();
  }
}
