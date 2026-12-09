import { targetedHold, targetedCancelHold } from "./hold";
import { PostgresDatabase } from "./database";
import { PostgresRepository } from "./repository";
import { targetedWorkflow } from "./workflow";
import { sessionPage } from "../../services/sessionPage";
import type { HotData } from "../types";
import { availability } from "../../services/bookings";
import { readWorkflow } from "./readWorkflow";
/** Node runtime only. The Worker never imports pg or accepts provider settings from a browser. */
export function postgresRuntime(db: PostgresDatabase): HotData {
  const repo = new PostgresRepository(db);
  // Coalesce opportunistic maintenance per process. Commands still validate
  // deadlines against server time; scheduled maintenance is independent.
  let pending:Promise<unknown>|undefined,lastSuccess=-Infinity,last:unknown;
  const maintain=()=>{if(pending)return pending;if(Date.now()-lastSuccess<5000)return Promise.resolve(last);pending=repo.maintenance(100,100).then(result=>{last=result;lastSuccess=Date.now();return result;}).finally(()=>{pending=undefined;});return pending;};
  return {
    hold: (a, i, k, e) => targetedHold(db, a, i, k, e),
    cancelHold: async (a, id, k, e) => {
      const r = await db.pool.query(
        "SELECT data FROM booking_requests WHERE college_id=$1 AND id=$2",
        [a.collegeId, id],
      );
      const b = r.rows[0] ? JSON.parse(r.rows[0].data) : null;
      const prior=await db.pool.query('SELECT fingerprint FROM mutations WHERE college_id=$1 AND user_id=$2 AND id=$3',[a.collegeId,a.id,k]);
      const replay=prior.rows[0]?JSON.parse(prior.rows[0].fingerprint):null;
      return b?.chainVersion
        ? targetedWorkflow(
            db,
            a,
            {
              kind: "cancel",
              id,
              key: k,
              expectedRevision: replay?.kind==='cancel'&&replay.id===id?replay.expectedRevision:b.revision,
              reason: "Cancelled by club lead",
            },
            e,
          )
        : targetedCancelHold(db, a, id, k);
    },
    session: (a, p) => sessionPage(db, a, p),
    availability: (a, v, d) => availability(db, a, v, d),
    register: (a, e, k, ack) => repo.register(a, e, k, ack),
    cancelRegistration: (a, e, k) => repo.cancelRegistration(a, e, k),
    workflow: async (a, c, env) => ({
      ...(await targetedWorkflow(db, a, c, env)),
      view: await readWorkflow(db, a, env),
    }),
    workflowRead: (a, e, k, t) => readWorkflow(db, a, e, k, t),
    maintain,
    feed: (a, c, n) => repo.feed(a, c, n),
    clubBookings: (a, c, k, n) => repo.clubBookings(a, c, k, n),
    queue: (a, k, n) => repo.queue(a, k, n),
    registrations: (a, e, k, id, n) => repo.registrations(a, e, k, id, n),
    notifications: (a, c, n) => repo.notifications(a, c, n),
  };
}
