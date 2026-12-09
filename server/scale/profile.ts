/** Local benchmark instrumentation only; excluded from Worker/runtime builds. */
import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";
import type { PostgresDatabase } from "../data/postgres/database";
import { targetedWorkflow } from "../data/postgres/workflow";
import { readWorkflow } from "../data/postgres/readWorkflow";
import type { HotData } from "../data/types";
export type Profile = {
  id: string;
  poolMs: number;
  sampledLockMs: number;
  commandMs: number;
  projectionMs: number;
  kind: string;
  stage: string;
  commandPoolMs: number;
  projectionPoolMs: number;
};
export async function installProfile(db: PostgresDatabase, data: HotData) {
  const active = new Map<string, Profile>(),
    context = new AsyncLocalStorage<Profile>();
  const origConnect = db.pool.connect.bind(db.pool);
  db.pool.connect = ((...args: any[]) => {
    const p = context.getStore(),
      t = performance.now();
    const record = () => {
      if (!p) return;
      const dt = performance.now() - t;
      p.poolMs += dt;
      if (p.stage === "command") p.commandPoolMs += dt;
      if (p.stage === "projection") p.projectionPoolMs += dt;
    };
    if (typeof args[0] === "function") {
      const cb = args[0];
      return origConnect((e, c, release) => {
        record();
        cb(e, c, release);
      });
    }
    return origConnect().then((c) => {
      record();
      return c;
    });
  }) as typeof db.pool.connect;
  db.pool.on("connect", (c) => {
    const query = c.query.bind(c);
    c.query = ((...args: any[]) => {
      const p = context.getStore(),
        sql = typeof args[0] === "string" ? args[0] : args[0]?.text;
      const r = (query as any)(...args);
      return p && sql === "BEGIN" && r?.then
        ? r.then(async (v: any) => {
            await query("SET LOCAL application_name='m4-profile:" + p.id + "'");
            return v;
          })
        : r;
    }) as typeof c.query;
  });
  const monitorUrl = process.env.CAMPUS_BENCH_MONITOR_URL!;
  if (new URL(monitorUrl).hostname !== "127.0.0.1")
    throw Error("Loopback profile monitor required");
  const monitor = new pg.Pool({ connectionString: monitorUrl, max: 1 });
  let stopped = false,
    last = performance.now(),
    timer: ReturnType<typeof setTimeout>;
  const poll = async () => {
    try {
      const rows = (
          await monitor.query(
            "SELECT application_name FROM pg_stat_activity WHERE wait_event_type='Lock' AND application_name LIKE 'm4-profile:%'",
          )
        ).rows,
        now = performance.now(),
        dt = now - last;
      last = now;
      for (const r of rows) {
        const p = active.get(r.application_name.slice(11));
        if (p) p.sampledLockMs += dt;
      }
    } catch (e) {
      console.error("Profile sampler failed", e);
      stopped = true;
    }
    if (!stopped) timer = setTimeout(poll, 2);
  };
  void poll();
  data.workflow = async (a, c, e) => {
    const p = context.getStore()!;
    p.kind = c.kind;
    p.stage = "command";
    const t = performance.now();
    const r = await targetedWorkflow(db, a, c, e);
    p.commandMs = performance.now() - t;
    p.stage = "projection";
    const v = performance.now();
    if(process.env.CAMPUS_BENCH_WITH_PROJECTION==="1") await readWorkflow(db,a,e);
    p.projectionMs = performance.now() - v;
    return r;
  };
  return {
    run: async <T>(work: (p: Profile) => Promise<T>) => {
      const p: Profile = {
        id: crypto.randomUUID(),
        poolMs: 0,
        sampledLockMs: 0,
        commandMs: 0,
        projectionMs: 0,
        kind: "",
        stage: "prelude",
        commandPoolMs: 0,
        projectionPoolMs: 0,
      };
      active.set(p.id, p);
      try {
        return await context.run(p, () => work(p));
      } finally {
        active.delete(p.id);
      }
    },
    close: async () => {
      stopped = true;
      clearTimeout(timer);
      await monitor.end();
    },
  };
}
