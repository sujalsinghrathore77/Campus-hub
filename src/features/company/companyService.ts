import { demoUsers } from "../../data/communityFixtures";
import { appError } from "../../lib/errors";
import type { CommunityPort } from "../../services/communityPort";
import { eventEnded } from "../events/eventQueries";
export function createCompanyOperations(ctx: CommunityPort) {
  return {
    setCompany(eventId: string, visible: boolean) {
      ctx.mutate((s) => {
        const e = ctx.assertPublic(s, eventId);
        if (
          visible &&
          (e.details.status !== "published" || eventEnded(e, ctx.now()))
        )
          throw appError(
            "CONFLICT",
            "Company matching is closed for this event.",
            "community",
            "setCompany",
          );
        const userId = ctx.currentUser().id;
        s.company = s.company.filter(
          (c) => c.eventId !== eventId || c.userId !== userId,
        );
        if (visible)
          s.company.push({ eventId, userId, createdAt: ctx.stamp() });
        else
          s.connections
            .filter(
              (c) =>
                c.eventId === eventId &&
                (c.fromUserId === userId || c.toUserId === userId),
            )
            .forEach((c) => {
              if (c.status === "pending" || c.status === "accepted")
                c.status = "declined";
            });
      });
    },
    companyPeople(eventId: string) {
      const s = ctx.read();
      ctx.assertPublic(s, eventId);
      const userId = ctx.currentUser().id;
      if (!s.company.some((c) => c.eventId === eventId && c.userId === userId))
        return [];
      return s.company
        .filter(
          (c) =>
            c.eventId === eventId &&
            c.userId !== userId &&
            !s.blocks.some(
              (b) =>
                (b.userId === userId && b.blockedUserId === c.userId) ||
                (b.userId === c.userId && b.blockedUserId === userId),
            ),
        )
        .map((c) => ({
          userId: c.userId,
          name:
            demoUsers.find((u) => u.id === c.userId)?.name ?? "Demo student",
        }));
    },
    requestConnection(eventId: string, toUserId: string) {
      ctx.mutate((s) => {
        const userId = ctx.currentUser().id;
        const e = ctx.assertPublic(s, eventId);
        if (e.details.status !== "published" || eventEnded(e, ctx.now()))
          throw appError(
            "CONFLICT",
            "Company matching is closed.",
            "community",
            "requestConnection",
          );
        if (
          userId === toUserId ||
          ![userId, toUserId].every((id) =>
            s.company.some((c) => c.eventId === eventId && c.userId === id),
          )
        )
          throw appError(
            "CONFLICT",
            "Both students must opt in to company visibility.",
            "community",
            "requestConnection",
          );
        if (
          s.blocks.some(
            (b) =>
              (b.userId === userId && b.blockedUserId === toUserId) ||
              (b.userId === toUserId && b.blockedUserId === userId),
          )
        )
          throw appError(
            "CONFLICT",
            "Connection requests are blocked.",
            "community",
            "requestConnection",
          );
        const existing = s.connections.find(
          (c) =>
            c.eventId === eventId &&
            ((c.fromUserId === userId && c.toUserId === toUserId) ||
              (c.fromUserId === toUserId && c.toUserId === userId)),
        );
        if (existing) return;
        s.connections.push({
          id: crypto.randomUUID(),
          eventId,
          fromUserId: userId,
          toUserId,
          status: "pending",
          createdAt: ctx.stamp(),
        });
      });
    },
    respondConnection(
      requestId: string,
      response: "accepted" | "declined" | "blocked",
    ) {
      ctx.mutate((s) => {
        const r = s.connections.find((c) => c.id === requestId);
        const userId = ctx.currentUser().id;
        if (!r || r.toUserId !== userId || r.status !== "pending")
          throw appError(
            "PERMISSION",
            "This pending request is not addressed to you.",
            "community",
            "respondConnection",
          );
        if (
          !s.company.some((c) => c.eventId === r.eventId && c.userId === userId)
        )
          throw appError(
            "CONFLICT",
            "Opt in before accepting a connection.",
            "community",
            "respondConnection",
          );
        if (response === "accepted") {
          const event = ctx.assertPublic(s, r.eventId);
          if (
            event.details.status !== "published" ||
            eventEnded(event, ctx.now())
          )
            throw appError(
              "CONFLICT",
              "Company matching is closed for this event.",
              "community",
              "respondConnection",
            );
          if (
            ![r.fromUserId, r.toUserId].every((id) =>
              s.company.some((c) => c.eventId === r.eventId && c.userId === id),
            )
          )
            throw appError(
              "CONFLICT",
              "Both students must still opt in to company visibility.",
              "community",
              "respondConnection",
            );
        }
        r.status = response;
        if (
          response === "blocked" &&
          !s.blocks.some(
            (b) => b.userId === userId && b.blockedUserId === r.fromUserId,
          )
        )
          s.blocks.push({ userId, blockedUserId: r.fromUserId });
      });
    },
    blockUser(otherId: string) {
      ctx.mutate((s) => {
        const userId = ctx.currentUser().id;
        if (otherId === userId || !demoUsers.some((u) => u.id === otherId))
          throw appError(
            "VALIDATION",
            "Choose another demo user.",
            "community",
            "blockUser",
          );
        if (
          !s.blocks.some(
            (b) => b.userId === userId && b.blockedUserId === otherId,
          )
        )
          s.blocks.push({ userId, blockedUserId: otherId });
        s.connections
          .filter(
            (c) =>
              (c.fromUserId === userId && c.toUserId === otherId) ||
              (c.fromUserId === otherId && c.toUserId === userId),
          )
          .forEach((c) => {
            c.status = "blocked";
          });
      });
    },
    connectionDetails(requestId: string) {
      const s = ctx.read();
      const userId = ctx.currentUser().id;
      const r = s.connections.find((c) => c.id === requestId);
      if (
        !r ||
        r.status !== "accepted" ||
        ![r.fromUserId, r.toUserId].includes(userId) ||
        ![r.fromUserId, r.toUserId].every((id) =>
          s.company.some((c) => c.eventId === r.eventId && c.userId === id),
        )
      )
        throw appError(
          "VALIDATION",
          "Connection details require mutual acceptance and active visibility.",
          "community",
          "connectionDetails",
        );
      const event = ctx.assertPublic(s, r.eventId);
      if (event.details.status !== "published" || eventEnded(event, ctx.now()))
        throw appError(
          "CONFLICT",
          "Company matching is closed for this event.",
          "community",
          "connectionDetails",
        );
      const otherId = r.fromUserId === userId ? r.toUserId : r.fromUserId;
      const name =
        demoUsers.find((u) => u.id === otherId)?.name ?? "Demo student";
      return `${name} · sample user. You both accepted an introduction for this event. Arrange a public meeting point in person; no phone or email is shared in this demo.`;
    },
  };
}
