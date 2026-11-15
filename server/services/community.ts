import { CommunityService } from "../../src/services/communityService";
import type { CommunityState } from "../../src/data/models";
import { AppError } from "../../src/lib/errors";
import { HttpError, assert } from "../http/errors";
import type { Account, Database } from "../types";
import { commit, loadSnapshot, priorMutation, stateDiff } from "../db/snapshot";
import {canManage} from "../../src/features/events/eventQueries";
import { inputFromEvent } from "../../src/features/events/eventQueries";
export const mutationNames = [
  "createDraft",
  "saveDraft",
  "publish",
  "lifecycle",
  "applyVolunteer",
  "setInterest",
  "setSaved",
  "setFollow",
  "register",
  "cancelRegistration",
  "ask",
  "deleteQuestion",
  "reply",
  "pin",
  "report",
  "hide",
  "postUpdate",
  "readNotification",
  "setCompany",
  "requestConnection",
  "respondConnection",
  "blockUser",
] as const;
export type MutationName = (typeof mutationNames)[number];
export async function mutateCommunity(
  db: Database,
  account: Account,
  operation: MutationName,
  args: unknown[],
  requestId: string,
): Promise<unknown> {
  assert(
    mutationNames.includes(operation) &&
      Array.isArray(args) &&
      args.length <= 3,
    400,
    "VALIDATION",
    "Choose a supported operation and arguments.",
  );
  const counts: Record<MutationName, number[]> = {
    createDraft: [2],
    saveDraft: [3],
    publish: [1],
    lifecycle: [2, 3],
    applyVolunteer: [1],
    setInterest: [2],
    setSaved: [2],
    setFollow: [2],
    register: [2],
    cancelRegistration: [1],
    ask: [2],
    deleteQuestion: [1],
    reply: [2],
    pin: [2],
    report: [2],
    hide: [2],
    postUpdate: [3],
    readNotification: [1],
    setCompany: [2],
    requestConnection: [2],
    respondConnection: [2],
    blockUser: [1],
  };
  assert(
    counts[operation].includes(args.length),
    400,
    "VALIDATION",
    "Check the operation fields.",
  );
  assert(
    args.every((v, i) =>
      operation === "saveDraft" && i === 1
        ? !!v && typeof v === "object" && !Array.isArray(v)
        : operation === "saveDraft" && i === 2
          ? Number.isInteger(v) && Number(v) >= 0
          : [
                "setInterest",
                "setSaved",
                "setFollow",
                "setCompany",
                "register",
              ].includes(operation) && i === 1
            ? typeof v === "boolean"
            : operation === "pin" && i === 0 && v === null
              ? true
              : typeof v === "string" && v.length <= 8000,
    ),
    400,
    "VALIDATION",
    "Check the operation field types.",
  );
  const fingerprint = JSON.stringify([operation, args]);
  for (let attempt = 0; attempt < 5; attempt++) {
    const snapshot = await loadSnapshot(db, account, Date.now());
    assert(snapshot.directory.users.some(u=>u.id===account.id),403,"COLLEGE_ACCESS_REQUIRED","Your college access is no longer active.");
    const previous = await priorMutation(db, account, requestId, fingerprint);
    if(previous){
      if(["saveDraft","publish","lifecycle"].includes(operation)){const e=snapshot.state.events.find(e=>e.id===args[0]);assert(e&&canManage(e,account.id,snapshot.directory.memberships),403,"PERMISSION","Only an authorised lead can retrieve this event operation.");if(operation==="publish"&&e.details.linkedBookingId)assert(e.details.venueState!=="changed"&&snapshot.bookings.some(b=>b.id===e.details.linkedBookingId&&b.status==="confirmed"),409,"CONFLICT","Venue changed: the linked booking is no longer confirmed.");}
      if(operation==="createDraft")assert(snapshot.directory.memberships.some(m=>m.id===args[0]&&m.userId===account.id&&m.role==="lead"),403,"PERMISSION","The lead assignment is no longer active.");
      return previous.result;
    }
    const recent = await db
      .prepare(
        "SELECT COUNT(*) total FROM audit_records WHERE college_id=? AND user_id=? AND operation=? AND created_at>?",
      )
      .bind(
        account.collegeId,
        account.id,
        operation,
        new Date(Date.now() - 3600000).toISOString(),
      )
      .first<{ total: number }>();
    const limit = operation === "ask" || operation === "createDraft" ? 20 : 120;
    assert(
      Number(recent?.total || 0) < limit,
      429,
      "RATE_LIMIT",
      "Too many requests. Please try again later.",
    );
    const key = "server.community";
    let state = structuredClone(snapshot.state);
    const storage = {
      getItem: (name: string) =>
        name === `${key}:user`
          ? account.id
          : name === key
            ? JSON.stringify(state)
            : null,
      setItem: (name: string, value: string) => {
        assert(
          name === key,
          403,
          "PERMISSION",
          "Account identity cannot be changed.",
        );
        state = JSON.parse(value) as CommunityState;
      },
    };
    const service = new CommunityService(
      storage,
      key,
      Date.now,
      () => {},
      snapshot.directory,
      ()=>({bookings:snapshot.bookings as unknown as import("../../src/services/bookingEvents/domain").BookingSource[],venues:snapshot.venues}),
    );
    try {
      // These inputs come from a server whitelist; no identity, role or college is accepted from the caller.
      assert(
        args.every(
          (arg, i) =>
            typeof arg === "string" ||
            typeof arg === "number" ||
            typeof arg === "boolean" ||
            arg === null ||
            (operation === "saveDraft" &&
              i === 1 &&
              arg &&
              typeof arg === "object"),
        ),
        400,
        "VALIDATION",
        "Check the operation fields.",
      );
      if (operation === "createDraft")
        assert(
          typeof args[1] === "string" && /^[\w-]{1,100}$/.test(args[1]),
          400,
          "VALIDATION",
          "Provide a stable event ID.",
        );
      if (
        [
          "setInterest",
          "setSaved",
          "setFollow",
          "setCompany",
          "register",
        ].includes(operation)
      )
        assert(
          typeof args[1] === "boolean",
          400,
          "VALIDATION",
          "Provide a true or false selection.",
        );
      if (operation === "lifecycle")
        assert(
          ["close", "cancel", "archive"].includes(String(args[1])),
          400,
          "VALIDATION",
          "Choose a valid event action.",
        );
      if (operation === "respondConnection")
        assert(
          ["accepted", "declined", "blocked"].includes(String(args[1])),
          400,
          "VALIDATION",
          "Choose a valid connection response.",
        );
      const fn = service[operation] as (...values: unknown[]) => unknown;
      const result = fn.apply(service, args);
      if (operation === "createDraft") {
        const event = state.events.find((e) => e.id === String(args[1]));
        if (event) event.details.eligibility = "Members of this college";
      }
      if (operation === "saveDraft" || operation === "publish") {
        const event = state.events.find((e) => e.id === args[0]);
        if (event?.details.posterId) {
          const asset = await db
            .prepare(
              "SELECT club_id FROM poster_assets WHERE college_id=? AND id=? AND status='uploaded'",
            )
            .bind(account.collegeId, event.details.posterId)
            .first<{ club_id: string }>();
          assert(
            asset && asset.club_id === event.details.clubId,
            403,
            "ASSET_PERMISSION",
            "Choose a poster uploaded for this organising club.",
          );
        }
        // Preserve identity/lifecycle from the service, not any extra fields in a submitted object.
        if (
          event &&
          operation === "saveDraft" &&
          event.details.status === "published"
        ) {
          const errors = service.validatePost(inputFromEvent(event));
          assert(!errors.length, 400, "VALIDATION", errors.join(" "));
        }
      }
      const eventAudits=state.events.filter(e=>e.details.linkedBookingId&&JSON.stringify(e)!==JSON.stringify(snapshot.state.events.find(old=>old.id===e.id))).map(e=>{
        const id=crypto.randomUUID(),createdAt=new Date().toISOString(),record={id,actorId:account.id,actorName:account.name,role:"club-lead",requestId:e.details.linkedBookingId!,action:"event-"+operation,previousState:snapshot.state.events.find(old=>old.id===e.id)?.details.status??"none",newState:e.details.status,occurredAt:createdAt,reason:e.details.cancellationReason||"Club lead saved event changes."};
        return db.prepare("INSERT INTO booking_audit(college_id,id,actor_id,request_id,created_at,data) VALUES(?,?,?,?,?,?)").bind(account.collegeId,id,account.id,record.requestId,createdAt,JSON.stringify(record));
      });
      await commit(
        db,
        snapshot,
        account,
        requestId,
        fingerprint,
        result,
        [...stateDiff(db, snapshot, state),...eventAudits],
        operation,
      );
      return result;
    } catch (error) {
      if (error instanceof AppError)
        throw new HttpError(
          error.code === "PERMISSION"
            ? 403
            : error.code === "NOT_FOUND"
              ? 404
              : error.code === "CONFLICT"
                ? 409
                : 400,
          error.code,
          error.message,
        );
      if (error instanceof HttpError) throw error;
      const message = error instanceof Error ? error.message : "";
      if (/REVISION_CONFLICT|UNIQUE constraint failed: mutations/.test(message))
        continue;
      throw error;
    }
  }
  throw new HttpError(
    409,
    "RETRY_CONFLICT",
    "Another account changed this information. Refresh and retry with the same request ID.",
  );
}
