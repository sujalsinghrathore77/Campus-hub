import { community, COMMUNITY_CHANGED } from "../communityService";
import { demoData, exclusiveDemo } from "../persistence/demoData";
import { COMMUNITY_KEY, readCommunity } from "../persistence/communityStorage";
import type {
  VolunteerCommand,
  VolunteerRole,
  VolunteerApplication,
  VolunteerHub,
} from "./contracts";
type StoredRole = VolunteerRole & { applications: VolunteerApplication[] };
type LocalState = ReturnType<typeof readCommunity> & {
  recruitment?: StoredRole[];
};
function read(): LocalState {
  return readCommunity(demoData);
}
function owns(role: { clubId: string }) {
  return community.leadMemberships().some((m) => m.clubId === role.clubId);
}
function projected(r: StoredRole): VolunteerRole {
  const own = r.applications.find(
    (x) => x.userId === community.currentUser().id,
  );
  const { applications, ...role } = r;
  return {
    ...role,
    filled: applications.filter((x) => x.status === "accepted").length,
    ownStatus: own?.status ?? null,
    ownRevision: own?.revision ?? null,
  };
}
export const localVolunteer = {
  roles(params: Record<string, string> = {}) {
    const roles = (read().recruitment ?? []).filter(
      (r) =>
        (!params.eventId || r.eventId === params.eventId) &&
        (!params.clubId || r.clubId === params.clubId) &&
        (!params.manage || owns(r)),
    );
    return {
      items: roles.map(projected),
      nextCursor: null,
      pendingApplicants: params.manage
        ? roles
            .flatMap((r) => r.applications)
            .filter((a) => a.status === "applied").length
        : undefined,
    };
  },
  applicants(id: string) {
    const r = read().recruitment?.find((r) => r.id === id);
    if (!r || !owns(r)) throw Error("Club lead access required.");
    return { items: r.applications, role: projected(r), nextCursor: null };
  },
  hub(): VolunteerHub {
    const roles = this.roles()
      .items.filter(
        (r) =>
          r.ownStatus === "accepted" &&
          r.status !== "cancelled" &&
          r.endMs > Date.now(),
      )
      .sort((a, b) => a.startMs - b.startMs);
    return { next: roles[0] ?? null, hours: 0, points: 0, certificates: [] };
  },
  async command(cmd: VolunteerCommand) {
    return exclusiveDemo(() => {
      const state = read(),
        roles = (state.recruitment ??= []),
        user = community.currentUser(),
        now = new Date().toISOString();
      const roleId = cmd.kind === "create" ? cmd.id : cmd.roleId;
      const r = roles.find((r) => r.id === roleId);
      const event = state.events.find(
        (e) => e.id === (cmd.kind === "create" ? cmd.eventId : r?.eventId),
      );
      if (!event) throw Error("Event unavailable.");
      const notice = (userId: string, title: string, text: string) =>
        state.notifications.push({
          id: crypto.randomUUID(),
          userId,
          eventId: event.id,
          title,
          text,
          read: false,
          createdAt: now,
        });
      if (
        cmd.kind !== "apply" &&
        cmd.kind !== "withdraw" &&
        !owns({ clubId: event.details.clubId })
      )
        throw Error("Club lead access required.");
      if (cmd.kind === "create" || cmd.kind === "edit") {
        const v = cmd.input,
          start = Date.parse(
            event.details.eventDate +
              "T" +
              event.details.startTime +
              ":00+05:30",
          ),
          end = Date.parse(
            event.details.eventDate + "T" + event.details.endTime + ":00+05:30",
          );
        if (
          event.details.status !== "published" ||
          event.details.venueState === "changed"
        )
          throw Error("Use a published event with an available venue.");
        if (
          !v.title.trim() ||
          v.description.trim().length < 5 ||
          !Number.isInteger(v.spots) ||
          v.spots < 1 ||
          v.spots > 5000
        )
          throw Error("Check the role title, description and places.");
        if (!(
          v.deadlineMs > Date.now() &&
          v.deadlineMs <= v.startMs &&
          v.startMs >= start &&
          v.endMs <= end &&
          v.startMs < v.endMs
        ))
          throw Error(
            "The shift must fit within the event window, with a future application deadline.",
          );
        if (cmd.kind === "create") {
          if (r) throw Error("Role already exists.");
          roles.unshift({
            ...v,
            id: roleId,
            eventId: event.id,
            clubId: event.details.clubId,
            eventTitle: event.title,
            venue: event.details.venueName,
            status: "open",
            filled: 0,
            revision: 1,
            createdAt: now,
            pauseReason: "",
            ownRevision: null,
            ownStatus: null,
            applications: [],
          });
          for (const f of state.follows.filter(
            (f) => f.clubId === event.details.clubId,
          ))
            notice(f.userId, "Volunteer call: " + v.title, event.title);
        } else {
          if (
            !r ||
            r.revision !== cmd.expectedRevision ||
            r.applications.some((a) => a.status === "accepted")
          )
            throw Error("This shift cannot be edited.");
          Object.assign(r, v, { revision: r.revision + 1 });
        }
      } else {
        if (!r) throw Error("Role unavailable.");
        const target = "userId" in cmd ? cmd.userId : user.id,
          app = r.applications.find((a) => a.userId === target);
        if (cmd.kind === "close" || cmd.kind === "cancel") {
          if (r.revision !== cmd.expectedRevision || !cmd.reason.trim())
            throw Error("Refresh the role and enter a reason.");
          r.status = cmd.kind === "cancel" ? "cancelled" : "closed";
          r.revision++;
        } else if (cmd.kind === "apply") {
          if (
            r.status !== "open" ||
            Date.now() >= r.deadlineMs ||
            projected(r).filled >= r.spots ||
            event.details.status !== "published" ||
            (app && app.status !== "withdrawn")
          )
            throw Error("Applications are closed or you already applied.");
          const next = {
            userId: user.id,
            name: user.name,
            year: user.year,
            status: "applied" as const,
            reason: "",
            revision: (app?.revision ?? 0) + 1,
            createdAt: now,
            overlap: false,
          };
          if (app) Object.assign(app, next);
          else r.applications.push(next);
        } else if ("expectedRevision" in cmd) {
          if (
            !app ||
            app.revision !== cmd.expectedRevision ||
            !cmd.reason.trim()
          )
            throw Error("Refresh the application and enter a reason.");
          if (
            cmd.kind === "accept" &&
            (app.status !== "applied" ||
              r.status === "cancelled" ||
              projected(r).filled >= r.spots ||
              roles.some(
                (other) =>
                  other.id !== r.id &&
                  other.status !== "cancelled" &&
                  other.startMs < r.endMs &&
                  r.startMs < other.endMs &&
                  other.applications.some(
                    (a) => a.userId === target && a.status === "accepted",
                  ),
              ))
          )
            throw Error(
              "This shift is full, unavailable or overlaps another accepted shift.",
            );
          app.status =
            cmd.kind === "accept"
              ? "accepted"
              : cmd.kind === "decline"
                ? "declined"
                : "withdrawn";
          app.reason = cmd.reason;
          app.revision++;
          if (cmd.kind !== "withdraw")
            notice(
              target,
              "Volunteer application " + app.status,
              event.title + " · " + r.title,
            );
        }
      }
      state.revision++;
      demoData.setItem(COMMUNITY_KEY, JSON.stringify(state));
      window.dispatchEvent(new Event(COMMUNITY_CHANGED));
      return { roleId, status: cmd.kind };
    });
  },
};
