import { AsyncLocalStorage } from "node:async_hooks";
import type { Account } from "../../types";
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
  if(e.code==='23P01'&&e.constraint==='volunteer_no_overlap')throw new HttpError(409,'VOLUNTEER_OVERLAP','This student has an overlapping accepted shift.');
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
      "08P01",
      "08000",
      "08003",
      "08006",
      "ECONNREFUSED",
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
  private context = new AsyncLocalStorage<{
    client?: pg.PoolClient;
    communityActive: boolean;
    scoped: boolean;
  }>();
  readonly communityGuard: "college" | "event";
  get inCommunityWrite() {
    return !!this.context.getStore()?.communityActive;
  }
  get scopedCommunityWrite() {
    return !!this.context.getStore()?.scoped;
  }
  private statements = new WeakMap<
    Statement,
    { sql: string; values: unknown[] }
  >();
  constructor(
    config: pg.PoolConfig & { communityGuard?: "college" | "event" },
  ) {
    const { communityGuard = "event", ...poolConfig } = config;
    this.communityGuard = communityGuard;
    this.pool = new pg.Pool({
      max: 20,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
      ...poolConfig,
    });
    // pg emits idle/late socket failures outside a query promise. Record them;
    // in-flight query rejections still propagate through the typed API error path.
    this.pool.on("error", (error) =>
      console.error(
        JSON.stringify({
          operation: "database_pool",
          code: (error as { code?: string }).code ?? "CONNECTION_LOST",
          errorType: error.name,
        }),
      ),
    );
    this.pool.on("connect", (client) =>
      client.on("error", (error) =>
        console.error(
          JSON.stringify({
            operation: "database_connection",
            code: (error as { code?: string }).code ?? "CONNECTION_LOST",
            errorType: error.name,
          }),
        ),
      ),
    );
  }
  prepare(sql: string): Statement {
    const spec = { sql: postgresSQL(sql), values: [] as unknown[] };
    const exec = async () => {
      try {
        const target = this.context.getStore()?.client ?? this.pool;
        const r = await target.query(spec.sql, spec.values);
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
    const scoped = this.context.getStore()?.client;
    if (scoped) {
      const out: Result<T>[] = [];
      for (const stmt of statements) {
        const spec = this.statements.get(stmt);
        if (!spec) throw Error("Statement belongs to another adapter");
        try {
          const r = await scoped.query(spec.sql, spec.values);
          out.push({
            success: true,
            results: r.rows,
            meta: { changes: r.rowCount ?? 0 },
          });
        } catch (e) {
          return pgError(e);
        }
      }
      return out;
    }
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
  /** Server-only entry; one event and actor pair, not a client-supplied role/guard. */
  async withCommunityWrite<T>(
    a: Account,
    operation: string,
    args: unknown[],
    work: () => Promise<T>,
  ): Promise<T> {
    if (this.communityGuard === "college")
      return this.context.run({ communityActive: true, scoped: false }, work);
    return this.transaction(async (c) => {
      let event = typeof args[0] === "string" ? args[0] : "",
        other = "",
        club = "";
      if (operation === "createDraft") event = String(args[1]);
      else if (
        ["deleteQuestion", "reply", "report", "hide"].includes(operation)
      ) {
        const r = await c.query(
          "SELECT event_id FROM questions WHERE college_id=$1 AND id=$2",
          [a.collegeId, args[0]],
        );
        event = r.rows[0]?.event_id ?? "";
      } else if (operation === "pin") event = String(args[1]);
      else if (operation === "readNotification") {
        const r = await c.query(
          "SELECT event_id FROM notifications WHERE college_id=$1 AND id=$2 AND user_id=$3",
          [a.collegeId, args[0], a.id],
        );
        event = r.rows[0]?.event_id ?? "";
      } else if (operation === "respondConnection") {
        const r = await c.query(
          "SELECT event_id,from_user_id,to_user_id FROM connection_requests WHERE college_id=$1 AND id=$2",
          [a.collegeId, args[0]],
        );
        event = r.rows[0]?.event_id ?? "";
        other = r.rows[0]
          ? r.rows[0].from_user_id === a.id
            ? r.rows[0].to_user_id
            : r.rows[0].from_user_id
          : "";
      } else if (operation === "setFollow") {
        club = event;
        event = "";
      } else if (operation === "blockUser") {
        other = event;
        event = "";
      } else if (operation === "requestConnection") other = String(args[1]);
      const users = [...new Set([a.id, ...(other ? [other] : [])])].sort();
      for (const user of users)
        await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          "community-user:" + a.collegeId + ":" + user,
        ]);
      if (event) {
        await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          "community-event:" + a.collegeId + ":" + event,
        ]);
        const er = await c.query(
          "SELECT club_id FROM events WHERE college_id=$1 AND id=$2 FOR UPDATE",
          [a.collegeId, event],
        );
        club = er.rows[0]?.club_id ?? club;
      }
      // Revocation/year/role changes wait for the checked rows; permissions are
      // still re-derived and validated by the service inside this transaction.
      await c.query(
        "SELECT user_id FROM college_memberships WHERE college_id=$1 AND user_id=ANY($2::text[]) ORDER BY user_id FOR SHARE",
        [a.collegeId, users],
      );
      if (operation === "createDraft") {
        const r = await c.query(
          "SELECT club_id FROM club_memberships WHERE college_id=$1 AND user_id=$2 AND id=$3 FOR SHARE",
          [a.collegeId, a.id, args[0]],
        );
        club = r.rows[0]?.club_id ?? "";
      }
      if (club) {
        await c.query(
          "SELECT id FROM clubs WHERE college_id=$1 AND id=$2 FOR SHARE",
          [a.collegeId, club],
        );
        await c.query(
          "SELECT id FROM club_memberships WHERE college_id=$1 AND club_id=$2 AND user_id=ANY($3::text[]) ORDER BY user_id FOR SHARE",
          [a.collegeId, club, users],
        );
      }
      return this.context.run(
        { client: c, communityActive: true, scoped: true },
        work,
      );
    });
  }
  async withAccountWrite<T>(userId:string,work:()=>Promise<T>):Promise<T>{
    return this.transaction(async c=>{
      const memberships=(await c.query('SELECT college_id FROM college_memberships WHERE user_id=$1 ORDER BY college_id LIMIT 101',[userId])).rows;
      for(const m of memberships)await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['community-user:'+m.college_id+':'+userId]);
      await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[userId]);
      await c.query('SELECT college_id FROM college_memberships WHERE user_id=$1 ORDER BY college_id FOR UPDATE',[userId]);
      await c.query('SELECT id FROM club_memberships WHERE user_id=$1 ORDER BY college_id,id FOR UPDATE',[userId]);
      return this.context.run({client:c,communityActive:false,scoped:false},work);
    });
  }
  close() {
    return this.pool.end();
  }
}
