import type { EventQuestion } from "../../data/models";
import { appError } from "../../lib/errors";
import type { CommunityPort } from "../../services/communityPort";
export function createDiscussionOperations(ctx: CommunityPort) {
  return {
    questions(eventId: string, moderation = false) {
      const s = ctx.read();
      if (moderation) ctx.managed(s, eventId);
      else ctx.assertPublic(s, eventId);
      return s.questions.filter(
        (q) =>
          q.eventId === eventId &&
          !q.deletedAt &&
          (moderation || !q.hiddenReason || !!q.adminRemovalReason),
      );
    },
    ask(eventId: string, text: string) {
      return ctx.mutate((state) => {
        const e = ctx.assertPublic(state, eventId);
        if (e.details.status !== "published")
          throw appError(
            "CONFLICT",
            "Questions are closed for this event.",
            "community",
            "ask",
          );
        ctx.requireText(text, 1, 600, "question");
        const userId = ctx.currentUser().id;
        if (
          state.questions.filter(
            (q) =>
              q.userId === userId &&
              Date.parse(q.createdAt) > ctx.now() - 60000,
          ).length >= 5
        )
          throw appError(
            "CONFLICT",
            "Please wait a minute before asking another question.",
            "community",
            "ask",
          );
        const duplicate = state.questions.find(
          (q) =>
            q.userId === userId &&
            q.eventId === eventId &&
            q.text === text.trim() &&
            !q.deletedAt &&
            Date.parse(q.createdAt) > ctx.now() - 5000,
        );
        if (duplicate) return duplicate;
        const q: EventQuestion = {
          id: crypto.randomUUID(),
          eventId,
          userId,
          text: text.trim(),
          createdAt: ctx.stamp(),
          reply: null,
          deletedAt: null,
          hiddenReason: null,
        };
        state.questions.push(q);
        return q;
      });
    },
    deleteQuestion(questionId: string) {
      ctx.mutate((s) => {
        const q = s.questions.find((q) => q.id === questionId);
        if (!q || q.userId !== ctx.currentUser().id)
          throw appError(
            "PERMISSION",
            "You can delete only your own questions.",
            "community",
            "deleteQuestion",
          );
        q.deletedAt = ctx.stamp();
      });
    },
    reply(questionId: string, text: string) {
      ctx.mutate((s) => {
        const q = s.questions.find((q) => q.id === questionId);
        if (!q || q.deletedAt || q.hiddenReason)
          throw appError(
            "NOT_FOUND",
            "Question unavailable.",
            "community",
            "reply",
          );
        const e = ctx.managed(s, q.eventId);
        ctx.requireText(text, 1, 1000, "reply");
        q.reply = {
          userId: ctx.currentUser().id,
          clubId: e.details.clubId,
          text: text.trim(),
          createdAt: ctx.stamp(),
        };
      });
    },
    pin(questionId: string | null, eventId: string) {
      ctx.mutate((s) => {
        const e = ctx.managed(s, eventId);
        if (
          questionId &&
          !s.questions.some(
            (q) =>
              q.id === questionId &&
              q.eventId === eventId &&
              q.reply &&
              !q.deletedAt &&
              !q.hiddenReason,
          )
        )
          throw appError(
            "VALIDATION",
            "Only a visible answered question can be pinned.",
            "community",
            "pin",
          );
        e.details.pinnedQuestionId = questionId;
        ctx.touch(e);
      });
    },
    report(questionId: string, reason: string) {
      ctx.mutate((s) => {
        const q = s.questions.find((q) => q.id === questionId);
        if (!q || q.deletedAt || q.hiddenReason)
          throw appError(
            "NOT_FOUND",
            "Question unavailable.",
            "community",
            "report",
          );
        ctx.assertPublic(s, q.eventId);
        ctx.requireText(reason, 5, 500, "report reason");
        const userId = ctx.currentUser().id;
        if (
          !s.reports.some(
            (r) => r.questionId === questionId && r.userId === userId,
          )
        )
          s.reports.push({
            id: crypto.randomUUID(),
            questionId,
            userId,
            reason: reason.trim(),
            createdAt: ctx.stamp(),
          });
      });
    },
    hide(questionId: string, reason: string) {
      ctx.mutate((s) => {
        const q = s.questions.find((q) => q.id === questionId);
        if (!q || q.deletedAt || q.adminRemovalReason)
          throw appError(
            "NOT_FOUND",
            "Question unavailable.",
            "community",
            "hide",
          );
        const e = ctx.managed(s, q.eventId);
        ctx.requireText(reason, 5, 500, "moderation reason");
        q.hiddenReason = reason.trim();
        if (e.details.pinnedQuestionId === questionId)
          e.details.pinnedQuestionId = null;
      });
    },
  };
}
