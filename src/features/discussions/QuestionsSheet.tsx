import { useState } from "react";
import { useCommunity } from "../../app/providers/CommunityProvider";
import {
  InlineError,
  TextActionForm,
  type Show,
} from "../../components/communityUI";
import { Badge } from "../../components/ui";
import { clubs, demoUsers } from "../../data/communityFixtures";
import { community } from "../../services/communityService";
export function QuestionsSheet({
  eventId,
  show,
  moderation = false,
}: {
  eventId: string;
  show: Show;
  moderation?: boolean;
}) {
  const { state } = useCommunity();
  const [error, setError] = useState("");
  const event = state.events.find((e) => e.id === eventId);
  const user = community.currentUser();
  if (!event) return <p>Event unavailable.</p>;
  let questions;
  try {
    questions = community.questions(eventId, moderation);
  } catch (e) {
    return <p role="alert">{(e as Error).message}</p>;
  }
  const reopen = () =>
    show({
      title: moderation ? "Manage questions" : "Ask club",
      sheet: true,
      body: (
        <QuestionsSheet eventId={eventId} show={show} moderation={moderation} />
      ),
    });
  const run = (action: () => void) => {
    try {
      action();
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div className="questions-sheet">
      <p className="muted">{event.title} · device-local questions</p>
      {questions.length === 0 && (
        <div className="small-empty">
          No questions yet. Start with a useful question for the club.
        </div>
      )}
      <div className="question-list">
        {questions.map((q) => (
          <article
            className={`question ${q.hiddenReason ? "hidden-question" : ""}`}
            key={q.id}
          >
            <div className="question-meta">
              <strong>
                {demoUsers.find((u) => u.id === q.userId)?.name ??
                  "Demo student"}
              </strong>
              <span className="muted">Demo student</span>
              {event.details.pinnedQuestionId === q.id && <Badge>Pinned</Badge>}
            </div>
            <p className="user-copy">{q.text}</p>
            {q.hiddenReason && (
              <p className="moderation-reason">Hidden: {q.hiddenReason}</p>
            )}
            {q.reply && (
              <div className="organiser-reply">
                <Badge tone="green">
                  Organiser ·{" "}
                  {clubs.find((c) => c.id === q.reply!.clubId)?.name}
                </Badge>
                <p className="user-copy">{q.reply.text}</p>
              </div>
            )}
            <div className="question-actions">
              {q.userId === user.id && (
                <button
                  className="text-button"
                  onClick={() => run(() => community.deleteQuestion(q.id))}
                >
                  Delete my question
                </button>
              )}
              <button
                className="text-button"
                onClick={() =>
                  show({
                    title: "Report question",
                    sheet: true,
                    body: (
                      <TextActionForm
                        label="Reason for report"
                        submitLabel="Submit report"
                        min={5}
                        max={500}
                        onSubmit={(reason) => {
                          community.report(q.id, reason);
                          reopen();
                        }}
                      />
                    ),
                  })
                }
              >
                Report
              </button>
              {moderation && !q.hiddenReason && (
                <>
                  <button
                    className="text-button"
                    onClick={() =>
                      show({
                        title: "Reply as organiser",
                        sheet: true,
                        body: (
                          <>
                            <blockquote>{q.text}</blockquote>
                            <TextActionForm
                              label="Organiser reply"
                              initial={q.reply?.text ?? ""}
                              max={1000}
                              submitLabel="Save reply"
                              onSubmit={(text) => {
                                community.reply(q.id, text);
                                reopen();
                              }}
                            />
                          </>
                        ),
                      })
                    }
                  >
                    {q.reply ? "Edit organiser reply" : "Reply"}
                  </button>
                  {q.reply && (
                    <button
                      className="text-button"
                      onClick={() =>
                        run(() =>
                          community.pin(
                            event.details.pinnedQuestionId === q.id
                              ? null
                              : q.id,
                            eventId,
                          ),
                        )
                      }
                    >
                      {event.details.pinnedQuestionId === q.id
                        ? "Unpin"
                        : "Pin answer"}
                    </button>
                  )}
                  <button
                    className="text-button danger-text"
                    onClick={() =>
                      show({
                        title: "Hide question",
                        sheet: true,
                        body: (
                          <TextActionForm
                            label="Moderation reason"
                            submitLabel="Hide from public results"
                            min={5}
                            max={500}
                            onSubmit={(reason) => {
                              community.hide(q.id, reason);
                              reopen();
                            }}
                          />
                        ),
                      })
                    }
                  >
                    Hide
                  </button>
                </>
              )}
            </div>
            {moderation &&
              state.reports
                .filter((r) => r.questionId === q.id)
                .map((r) => (
                  <p className="moderation-reason" key={r.id}>
                    Reported: {r.reason}
                  </p>
                ))}
          </article>
        ))}
      </div>
      <InlineError error={error} />
      {!moderation && event.details.status === "published" && (
        <TextActionForm
          label="Your question"
          submitLabel="Ask club"
          onSubmit={(text) => community.ask(eventId, text)}
        />
      )}
      <p className="demo-note">
        Questions and replies are saved locally. Organisers cannot edit a
        student's question. Never share sensitive contact information here.
      </p>
    </div>
  );
}
