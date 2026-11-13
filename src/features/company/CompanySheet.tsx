import { SharedPaging } from "../../components/SharedPaging";
import { sharedMode } from "../../services/shared/runtime";
import { useState } from "react";
import { useCommunity } from "../../app/providers/CommunityProvider";
import { InlineError } from "../../components/communityUI";
import { Badge, Button } from "../../components/ui";
import { demoUsers } from "../../data/communityFixtures";
import { community } from "../../services/communityService";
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
  const run = async (fn: () => unknown | Promise<unknown>) => {
    try {
      await fn();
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
        {sharedMode
          ? "Only students who opt in appear. Your display name becomes visible here after consent. Registration lists, phone numbers and email addresses are private."
          : "Only explicitly opted-in demo students appear. Your display name becomes visible here after consent. No registration list, phone number or email is shared."}
      </p>
      {!opted ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (consent)
              run(async () => await community.setCompany(eventId, true));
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
            <Badge tone="green">
              {sharedMode
                ? "Your name is visible"
                : "Your demo name is visible"}
            </Badge>
            <button
              className="text-button"
              onClick={() =>
                run(async () => await community.setCompany(eventId, false))
              }
            >
              Leave list
            </button>
          </div>
          {people.length === 0 && (
            <div className="small-empty">
              {sharedMode
                ? "No other students have opted in yet."
                : "No other demo students have opted in yet. You can explore this with another labelled demo user."}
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
                      run(
                        async () =>
                          await community.requestConnection(
                            eventId,
                            person.userId,
                          ),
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
                        run(
                          async () =>
                            await community.respondConnection(r.id, "accepted"),
                        )
                      }
                    >
                      Accept introduction
                    </Button>
                    <button
                      className="text-button"
                      onClick={() =>
                        run(
                          async () =>
                            await community.respondConnection(r.id, "declined"),
                        )
                      }
                    >
                      Decline
                    </button>
                    <button
                      className="text-button danger-text"
                      onClick={() =>
                        run(
                          async () =>
                            await community.respondConnection(r.id, "blocked"),
                        )
                      }
                    >
                      Block
                    </button>
                  </div>
                ) : r.status === "accepted" ? (
                  <>
                    <button
                      className="text-button"
                      onClick={async () => {
                        try {
                          setIntro(await community.connectionDetails(r.id));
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
                      onClick={() =>
                        run(async () => await community.blockUser(other!.id))
                      }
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
      <SharedPaging details />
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
