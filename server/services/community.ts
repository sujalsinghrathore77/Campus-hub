import { loadScope, type Scope } from "../data/targeted/scope";
import { enqueue } from "../data/targeted/outbox";
import { CommunityService } from "../../src/services/communityService";
import type { CommunityState } from "../../src/data/models";
import { AppError } from "../../src/lib/errors";
import { HttpError, assert } from "../http/errors";
import type { Account, Database } from "../types";
import { commit, priorMutation, stateDiff } from "../db/snapshot";
import { acceptsRegistrations, canManage } from "../../src/features/events/eventQueries";
import { inputFromEvent } from "../../src/features/events/eventQueries";
export const mutationNames = [
  "createDraft",
  "saveDraft",
  "configureRegistration",
  "setRegistrationState",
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
  assert(operation!=='applyVolunteer',409,'VOLUNTEER_ROLE_REQUIRED','Apply to an event-linked volunteer role from the feed.');
  const counts: Record<MutationName, number[]> = {
    createDraft: [2, 3],
    saveDraft: [3],
    configureRegistration: [3],
    setRegistrationState: [3],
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
      ((["saveDraft", "configureRegistration"].includes(operation) && i === 1) || (operation === "createDraft" && i === 2))
        ? !!v && typeof v === "object" && !Array.isArray(v)
        : ["saveDraft","configureRegistration","setRegistrationState"].includes(operation) && i === 2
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
  if (db.withCommunityWrite && !db.inCommunityWrite)
    return db.withCommunityWrite(account, operation, args, () =>
      mutateCommunity(db, account, operation, args, requestId),
    );
  const fingerprint = JSON.stringify([operation, args]);
  for (let attempt = 0; attempt < 5; attempt++) {
    const scope: Scope = { operation };
    if (operation === "createDraft") {
      scope.eventId = String(args[1]);
      scope.membershipId = String(args[0]);
    } else if (
      ["deleteQuestion", "reply", "report", "hide"].includes(operation)
    )
      scope.questionId = String(args[0]);
    else if (operation === "pin") {
      scope.eventId = String(args[1]);
      scope.questionId = args[0] ? String(args[0]) : undefined;
    } else if (operation === "respondConnection")
      scope.connectionId = String(args[0]);
    else if (operation === "readNotification")
      scope.notificationId = String(args[0]);
    else if (operation === "blockUser") scope.otherUserId = String(args[0]);
    else if (operation === "setFollow") scope.clubId = String(args[0]);
    else scope.eventId = String(args[0]);
    if (operation === "requestConnection") scope.otherUserId = String(args[1]);
    const snapshot = await loadScope(db, account, scope);
    assert(
      snapshot.directory.users.some((u) => u.id === account.id),
      403,
      "COLLEGE_ACCESS_REQUIRED",
      "Your college access is no longer active.",
    );
    const post = snapshot.state.events[0];
    const managesRegistration = operation === "configureRegistration" || operation === "setRegistrationState";
    const registrationAdmin = managesRegistration && !!await db.prepare(
      "SELECT 1 FROM workflow_staff WHERE college_id=? AND user_id=? AND role='super-admin'",
    ).bind(account.collegeId,account.id).first();
    if (managesRegistration) {
      assert(post && (registrationAdmin || canManage(post, account.id, snapshot.directory.memberships)),
        403,"PERMISSION","Only an authorised club lead or college super admin can manage registration.");
    }
    assert(registrationAdmin || post?.details.announcementAudience !== "club-members" ||
      snapshot.directory.memberships.some(m=>m.clubId===post.details.clubId && m.userId===account.id),
      404,"NOT_FOUND","This post is not available.");
    if((operation==="lifecycle" || managesRegistration) && post)
      assert(!await db.prepare("SELECT 1 FROM admin_club_state WHERE college_id=? AND club_id=? AND state IN ('archived','suspended')")
        .bind(account.collegeId,snapshot.state.events[0].details.clubId).first(),
        403,"PERMISSION","This club is no longer active.");
    if(operation==='publish'){
      const target=snapshot.state.events.find(e=>e.id===args[0]);
      assert(target&&await db.prepare('SELECT 1 FROM clubs WHERE college_id=? AND id=? AND verified=1').bind(account.collegeId,target.details.clubId).first(),403,'CLUB_UNVERIFIED','Your club must be verified by a college super admin before posting.');
    }
    const previous = await priorMutation(db, account, requestId, fingerprint);
    if (previous) {
      if (["saveDraft", "publish", "lifecycle"].includes(operation)) {
        const e = snapshot.state.events.find((e) => e.id === args[0]);
        assert(
          e && canManage(e, account.id, snapshot.directory.memberships),
          403,
          "PERMISSION",
          "Only an authorised lead can retrieve this event operation.",
        );
        if (operation === "publish" && e.details.linkedBookingId)
          assert(
            e.details.venueState !== "changed" &&
              snapshot.bookings.some(
                (b) =>
                  b.id === e.details.linkedBookingId &&
                  b.status === "confirmed",
              ),
            409,
            "CONFLICT",
            "Venue changed: the linked booking is no longer confirmed.",
          );
      }
      if (operation === "createDraft")
        assert(
          snapshot.directory.memberships.some(
            (m) =>
              m.id === args[0] && m.userId === account.id && m.role === "lead",
          ),
          403,
          "PERMISSION",
          "The lead assignment is no longer active.",
        );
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
    const originalSeed = state.events[0]?.details.seedRegistrationCount;
    if (state.events[0])
      state.events[0].details.seedRegistrationCount +=
        snapshot.registeredAdjustment;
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
      () => ({
        bookings:
          snapshot.bookings as unknown as import("../../src/services/bookingEvents/domain").BookingSource[],
        venues: snapshot.venues,
      }),
      registrationAdmin,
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
            (((["saveDraft", "configureRegistration"].includes(operation) && i === 1) || (operation === "createDraft" && i === 2)) &&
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
      if (operation === "setRegistrationState")
        assert(["pause","reopen","close"].includes(String(args[1])),400,"VALIDATION","Choose a registration action.");
      if (operation === "lifecycle")
        assert(
          ["close", "cancel", "archive", "delete-draft"].includes(String(args[1])),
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
      if(operation==='publish'){
        const event=state.events.find(e=>e.id===args[0]);
        assert(event&&await db.prepare('SELECT 1 FROM clubs WHERE college_id=? AND id=? AND verified=1').bind(account.collegeId,event.details.clubId).first(),403,'CLUB_UNVERIFIED','Your club must be verified by a college super admin before posting.');
      }
      const fn = service[operation] as (...values: unknown[]) => unknown;
      const result = fn.apply(service, args);
      if (operation === "createDraft") {
        const event = state.events.find((e) => e.id === String(args[1]));
        if (event && args.length===2) event.details.eligibility = "Members of this college";
      }
      if (operation === "saveDraft" || operation === "publish" || (operation === "createDraft" && args.length===3)) {
        const event = state.events.find((e) => e.id === (operation === "createDraft" ? args[1] : args[0]));
        if (event?.details.posterId) {
          const asset = await db
            .prepare(
              "SELECT club_id FROM poster_assets WHERE college_id=? AND id=? AND status='uploaded'" +
                (db.scopedCommunityWrite ? " FOR SHARE" : ""),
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
      // Domain counts use a targeted aggregate; never persist its virtual count.
      if (state.events[0] && originalSeed !== undefined)
        state.events[0].details.seedRegistrationCount = originalSeed;
      if (
        originalSeed !== undefined &&
        result &&
        typeof result === "object" &&
        "details" in result
      )
        (result as any).details.seedRegistrationCount = originalSeed;
      const sideWrites: import("../types").Statement[] = [];
      if (operation === "publish" && snapshot.state.events[0]?.details.status !== "published") {
        const event = state.events[0];
        sideWrites.push(enqueue(db,{id:JSON.stringify(["published",account.collegeId,event.id]), college:account.collegeId,event:event.id,club:event.details.clubId,kind:"published",title:(event.details.postKind==="announcement"?"New announcement: ":"New event: ")+event.title,message:event.club+(event.details.postKind==="announcement"?" posted an announcement.":" posted an event."),audience:"followers"}));
      }
      for (const update of state.updates.filter(
        (u) => !snapshot.state.updates.some((old) => old.id === u.id),
      )) {
        if (!["time", "venue", "cancellation"].includes(update.kind)) continue;
        const e = state.events.find((e) => e.id === update.eventId)!;
        sideWrites.push(
          enqueue(db, {
            id: "update:" + update.id,
            college: account.collegeId,
            event: e.id,
            club: e.details.clubId,
            kind: update.kind + ":" + update.id,
            title: `${e.title}: ${update.kind === "cancellation" ? "cancelled" : update.kind + " update"}`,
            message: update.text,
            audience: update.kind === "cancellation" ? "all" : "registered",
          }),
        );
      }
      // Promotions may exceed one bounded read. Continue via an idempotent job.
      if (
        (operation === "saveDraft" || operation === "configureRegistration" ||
          (operation === "setRegistrationState" && args[1] === "reopen")) &&
        state.events[0]?.details.status === "published" && acceptsRegistrations(state.events[0].details) &&
        !state.events[0].details.registrationsClosed
      )
        sideWrites.push(
          enqueue(db, {
            id: "promotion:" + requestId,
            college: account.collegeId,
            event: state.events[0].id,
            club: state.events[0].details.clubId,
            kind: "promotion:" + requestId,
            title: "A place is yours",
            message: "You were promoted from the waitlist.",
          }),
        );
      for (const n of state.notifications.filter(
        (n) => !snapshot.state.notifications.some((old) => old.id === n.id),
      ))
        sideWrites.push(
          enqueue(db, {
            id: "personal:" + n.id,
            college: account.collegeId,
            event: n.eventId,
            club: state.events[0]?.details.clubId ?? "",
            kind: "personal:" + n.id,
            title: n.title,
            message: n.text,
            userId: n.userId,
          }),
        );
      state.notifications = snapshot.state.notifications;
      if (operation === "setCompany" && args[1] === false)
        sideWrites.push(
          db
            .prepare(
              "UPDATE connection_requests SET data=json_set(data,'$.status','declined') WHERE college_id=? AND event_id=? AND(from_user_id=? OR to_user_id=?) AND json_extract(data,'$.status') IN('pending','accepted')",
            )
            .bind(account.collegeId, args[0], account.id, account.id),
        );
      if (
        operation === "blockUser" ||
        (operation === "respondConnection" && args[1] === "blocked")
      ) {
        const other =
          scope.otherUserId ?? snapshot.state.connections[0]?.fromUserId;
        sideWrites.push(
          db
            .prepare(
              "UPDATE connection_requests SET data=json_set(data,'$.status','blocked') WHERE college_id=? AND((from_user_id=? AND to_user_id=?) OR(from_user_id=? AND to_user_id=?))",
            )
            .bind(account.collegeId, account.id, other, other, account.id),
        );
      }
      const eventAudits = state.events
        .filter(
          (e) =>
            e.details.linkedBookingId &&
            JSON.stringify(e) !==
              JSON.stringify(
                snapshot.state.events.find((old) => old.id === e.id),
              ),
        )
        .map((e) => {
          const id = crypto.randomUUID(),
            createdAt = new Date().toISOString(),
            record = {
              id,
              actorId: account.id,
              actorName: account.name,
              role: registrationAdmin ? "super-admin" : "club-lead",
              requestId: e.details.linkedBookingId!,
              action: "event-" + operation,
              previousState:
                snapshot.state.events.find((old) => old.id === e.id)?.details
                  .status ?? "none",
              newState: e.details.draftDeletedAt ? "draft deleted" : e.details.leadArchivedAt ? "management archived" : e.details.status,
              occurredAt: createdAt,
              reason:
                e.details.cancellationReason ||
                "Saved event changes.",
            };
          return db
            .prepare(
              "INSERT INTO booking_audit(college_id,id,actor_id,request_id,created_at,data) VALUES(?,?,?,?,?,?)",
            )
            .bind(
              account.collegeId,
              id,
              account.id,
              record.requestId,
              createdAt,
              JSON.stringify(record),
            );
        });
      await commit(
        db,
        snapshot,
        account,
        requestId,
        fingerprint,
        result,
        [...sideWrites, ...stateDiff(db, snapshot, state), ...eventAudits],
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
