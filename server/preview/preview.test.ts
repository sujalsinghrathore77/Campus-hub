import {enqueue,drainDeliveries} from "../data/targeted/outbox";
import { describe, it, expect } from "vitest";
import { accounts, previewDatabase } from "./fixtures";
import { previewEnabled, previewUnavailable } from "./settings";
import { api } from "../http/api";
describe("preview identity boundary", () => {
  it("refuses production before serving fixtures", () =>
    expect(() =>
      previewEnabled({
        CAMPUS_PREVIEW_IDENTITIES: "1",
        NODE_ENV: "production",
      }),
    ).toThrow(/non-production/));
  it("defaults off, hides every fixture endpoint and preserves normal sign-in", () => {
    expect(previewEnabled({})).toBe(false);
    for (const route of ["workspace", "session", "reset"])
      expect(previewUnavailable("/__preview/" + route)?.status).toBe(404);
    expect(previewUnavailable("/signin-with-chatgpt")).toBeNull();
  });
  it("all fixture sessions project only Preview College, even with other college data present", async () => {
    const db = previewDatabase();
    try {
      db.connection.exec(
        "INSERT INTO colleges VALUES('other','Other private college',1,0); INSERT INTO clubs VALUES('other','private','Private club','PC',1)",
      );
      for (const [id] of accounts) {
        const response = await api(
          new Request("http://localhost/api/session?college=other", {
            headers: {
              "oai-authenticated-user-id": id,
              "oai-authenticated-user-email": id + "@preview.invalid",
            },
          }),
          { DB: db },
        );
        expect(response.status).toBe(200);
        const session = await response.json();
        expect(session.college.id).toBe("preview");
        expect(session.clubs.map((c: { id: string }) => c.id)).toEqual([
          "coding", "ieee", "photography",
        ]);
      }
    } finally {
      db.close();
    }
  });
});

it("retries each follower delivery once per event or call, excluding non-followers",async()=>{
  const db=previewDatabase();
  try {
    for(const kind of ["published","call"]){
      const job={id:"test:"+kind,college:"preview",event:"review-event",club:"ieee",title:kind,message:"TechFest",kind,audience:"followers" as const};
      for(let attempt=0;attempt<2;attempt++){
        await enqueue(db,job).run();
        await drainDeliveries(db,10,10);
      }
    }
    expect(db.connection.prepare("SELECT user_id,event_id FROM notifications ORDER BY id").all()).toEqual([
      {user_id:"asha",event_id:"review-event"},{user_id:"asha",event_id:"review-event"}
    ]);
  } finally {db.close()}
});
