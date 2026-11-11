import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Button } from "./components";
import { community } from "./communityService";
import { clubs, demoUsers } from "./communityData";
import { useCommunity } from "./communityContext";
import { InlineError, TextActionForm, type Show } from "./communityUI";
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
export function NotificationsSheet() {
  const { state } = useCommunity();
  const user = community.currentUser();
  const own = state.notifications
    .filter((n) => n.userId === user.id)
    .slice()
    .reverse();
  const [error, setError] = useState("");
  return (
    <div className="notification-list">
      <p className="muted">
        Local demo notifications · no email or push delivery
      </p>
      {own.length === 0 && (
        <>
          <p>
            <strong>TechFest is coming up</strong>
            <br />
            Sat 14 Nov · 5 PM · Main Auditorium
          </p>
          <p className="muted">
            Seeded demo notice. Changes to your registered events will appear
            here.
          </p>
        </>
      )}
      {own.map((n) => (
        <article className={`notification ${n.read ? "read" : ""}`} key={n.id}>
          <strong>{n.title}</strong>
          <p className="user-copy">{n.text}</p>
          <Link to={`/events/${n.eventId}`}>View event</Link>
          {!n.read && (
            <button
              className="text-button"
              onClick={() => {
                try {
                  community.readNotification(n.id);
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              Mark read
            </button>
          )}
        </article>
      ))}
      <InlineError error={error} />
    </div>
  );
}
export function CompanySheet({ eventId }: { eventId: string }) {
  const { state } = useCommunity();
  const user = community.currentUser();
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [intro, setIntro] = useState("");
  const opted = state.company.some(
    (c) => c.eventId === eventId && c.userId === user.id,
  );
  let people: ReturnType<typeof community.companyPeople> = [];
  try {
    people = community.companyPeople(eventId);
  } catch (e) {
    return <p role="alert">{(e as Error).message}</p>;
  }
  const requests = state.connections.filter(
    (c) =>
      c.eventId === eventId &&
      (c.fromUserId === user.id || c.toUserId === user.id),
  );
  const run = (fn: () => void) => {
    try {
      fn();
      setError("");
      setIntro("");
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div className="company-sheet">
      <p>Find company is optional and separate from registration.</p>
      <p className="muted">
        Only explicitly opted-in demo students appear. Your display name becomes
        visible here after consent. No registration list, phone number or email
        is shared.
      </p>
      {!opted ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (consent) run(() => community.setCompany(eventId, true));
          }}
        >
          <label className="check-label">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              required
            />
            Show my demo name to other students looking for company for this
            event.
          </label>
          <Button className="full" disabled={!consent}>
            Look for company
          </Button>
        </form>
      ) : (
        <>
          <div className="company-status">
            <Badge tone="green">Your demo name is visible</Badge>
            <button
              className="text-button"
              onClick={() => run(() => community.setCompany(eventId, false))}
            >
              Leave list
            </button>
          </div>
          {people.length === 0 && (
            <div className="small-empty">
              No other demo students have opted in yet. You can explore this
              with another labelled demo user.
            </div>
          )}
          {people.map((person) => {
            const request = requests.find((r) =>
              [r.fromUserId, r.toUserId].includes(person.userId),
            );
            return (
              <div className="company-person card" key={person.userId}>
                <div>
                  <strong>{person.name}</strong>
                  <p className="muted">Sample student · opted in</p>
                </div>
                {!request ? (
                  <Button
                    onClick={() =>
                      run(() =>
                        community.requestConnection(eventId, person.userId),
                      )
                    }
                  >
                    Request intro
                  </Button>
                ) : (
                  <Badge
                    tone={request.status === "accepted" ? "green" : "amber"}
                  >
                    {request.status}
                  </Badge>
                )}
              </div>
            );
          })}
          {requests.map((r) => {
            const incoming = r.toUserId === user.id;
            const other = demoUsers.find(
              (u) => u.id === (incoming ? r.fromUserId : r.toUserId),
            );
            return (
              <article className="connection-request" key={r.id}>
                <p>
                  <strong>{other?.name ?? "Sample student"}</strong> ·{" "}
                  {incoming ? "Incoming" : "Outgoing"} introduction
                </p>
                {r.status === "pending" && incoming ? (
                  <div className="compact-actions">
                    <Button
                      onClick={() =>
                        run(() => community.respondConnection(r.id, "accepted"))
                      }
                    >
                      Accept introduction
                    </Button>
                    <button
                      className="text-button"
                      onClick={() =>
                        run(() => community.respondConnection(r.id, "declined"))
                      }
                    >
                      Decline
                    </button>
                    <button
                      className="text-button danger-text"
                      onClick={() =>
                        run(() => community.respondConnection(r.id, "blocked"))
                      }
                    >
                      Block
                    </button>
                  </div>
                ) : r.status === "accepted" ? (
                  <>
                    <button
                      className="text-button"
                      onClick={() => {
                        try {
                          setIntro(community.connectionDetails(r.id));
                          setError("");
                        } catch (e) {
                          setError((e as Error).message);
                        }
                      }}
                    >
                      View mutual introduction
                    </button>
                    <button
                      className="text-button danger-text"
                      onClick={() => run(() => community.blockUser(other!.id))}
                    >
                      Block further requests
                    </button>
                  </>
                ) : (
                  <p className="muted">
                    {r.status === "pending"
                      ? "Waiting for their acceptance."
                      : `Introduction ${r.status}.`}
                  </p>
                )}
              </article>
            );
          })}
        </>
      )}
      <InlineError error={error} />
      {intro && (
        <p className="introduction" role="status">
          {intro}
        </p>
      )}
      <p className="demo-note">
        Device-local sample introductions. No messages are sent and no chat is
        created. Leaving removes your visibility and access to introductions.
      </p>
    </div>
  );
}
