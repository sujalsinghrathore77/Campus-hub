import { test, expect, type Page } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import type { WorkflowCommitted } from "../src/services/workflow/committed";
import type { WorkflowView } from "../src/services/workflow/engine";
const origin = "http://127.0.0.1:" + (process.env.CAMPUS_EVAL_PORT ?? "5198");
const date = (offset: number) =>
  new Date(Date.now() + 19800000 + offset * 86400000)
    .toISOString()
    .slice(0, 10);
async function login(page: Page, user: string) {
  const r = await page.request.post("/__preview/session", {
    headers: { Origin: origin },
    form: { user },
    maxRedirects: 0,
  });
  expect(r.status()).toBe(303);
}
async function command(page: Page, body: object) {
  return page.request.post("/api/workflow", {
    headers: { Origin: origin, "X-CampusEvent-CSRF": "same-origin" },
    data: { key: randomUUID(), ...body },
  });
}
function submission(
  day: number,
  venueId = "lab",
  eventName = "Campus research forum " + day,
  clubId = "ieee",
  start = 16,
  end = 18,
) {
  return {
    kind: "submit",
    eventName,
    venueId,
    clubId,
    date: date(day),
    start,
    end,
    purpose: "Student presentations and discussion",
    attendees: 45,
    recruit: false,
  };
}
async function ok(
  r: Awaited<ReturnType<typeof command>>,
): Promise<WorkflowCommitted> {
  expect(r.status(), await r.text()).toBe(200);
  return r.json();
}
async function view(p: Page, id: string): Promise<WorkflowView> {
  const r = await p.request.get("/api/workflow?id=" + id);
  expect(r.ok()).toBe(true);
  return r.json();
}
async function decision(p: Page, id: string, action = "approve") {
  const b = (await view(p, id)).requests.find((b) => b.id === id)!;
  return command(p, {
    kind: "decide",
    id,
    expectedRevision: b.revision,
    stepId: b.chain[b.step].id,
    decision: action,
    reason: "Reviewed the booking purpose",
  });
}
async function slots(p: Page, venueId: string, day: number) {
  const r = await p.request.get("/api/bookings/availability", {
    params: { venueId, date: date(day) },
  });
  expect(r.ok()).toBe(true);
  return (await r.json()).blocks as { kind: string; start: number }[];
}
test.beforeAll(async ({ browser }) => {
  const db = new DatabaseSync(process.env.CAMPUS_EVAL_FIXTURE!);
  try {
    expect(db.prepare("SELECT id FROM colleges").all()).toEqual([
      { id: "preview" },
    ]);
    console.log(
      "Original chains",
      db.prepare("SELECT venue_id,steps FROM workflow_chains").all(),
    );
    if (!db.prepare("SELECT id FROM venue_resources WHERE id='lab'").get()) {
      db.exec(`BEGIN;
        INSERT INTO venue_resources SELECT college_id,'lab','Research seminar hall',json_set(data,'$.id','lab','$.name','Research seminar hall'),opens_minutes,closes_minutes,increment_minutes,approval_chain FROM venue_resources WHERE id='ana';
        INSERT INTO workflow_chains SELECT college_id,'lab',1,steps FROM workflow_chains WHERE venue_id='ana';
        UPDATE workflow_staff SET venues=json_insert(venues,'$[#]','lab');
        INSERT INTO clubs VALUES('preview','nature','Nature Club','NC',1);
        INSERT INTO club_memberships VALUES('preview','nature-lead','nature','member','lead');COMMIT;`);
    }
  } finally {
    db.close();
  }
  const p = await browser.newPage({
    baseURL: origin,
    viewport: { width: 390, height: 844 },
  });
  try {
    await login(p, "super");
    await p.goto("/workflow/chains");
    await p.getByLabel("Venue approval chain").selectOption("lab");
    if (await p.getByText("Version 1", { exact: true }).isVisible()) {
      await p
        .getByRole("button", { name: "Remove Resource admin", exact: true })
        .click();
      await p.getByRole("button", { name: "Preview chain change" }).click();
      await p.getByRole("button", { name: "Save new chain version" }).click();
    }
    await expect(p.getByText("Version 2", { exact: true })).toBeVisible();
  } finally {
    await p.close();
  }
});
for (const [day, venue, roles] of [
  [10, "lab", ["faculty", "hod"]],
  [11, "ana", ["faculty", "hod", "resource"]],
] as const) {
  test(
    (venue === "lab" ? "S1" : "S2") + " captured chain, hold and final draft",
    async ({ browser }) => {
      const p = await browser.newPage({
        baseURL: origin,
        viewport: { width: 390, height: 844 },
      });
      await login(p, "isha");
      await p.goto("/workflow/book");
      await p
        .getByRole("combobox", { name: "Venue", exact: true })
        .selectOption(venue);
      await p.getByLabel("Event name").fill(submission(day).eventName);
      await p.getByLabel("Event purpose").fill(submission(day).purpose);
      await p.getByRole("button", { name: "Choose date and time" }).click();
      await p.locator('[data-date="' + date(day) + '"]').click();
      await p.getByRole("button", { name: "Hold slot and request" }).click();
      await expect(p).toHaveURL(/workflow\/requests\//);
      const id = p.url().split("/").at(-1)!;
      await expect(
        p.getByRole("heading", { name: "Approval history" }),
      ).toBeVisible();
      if (venue === "lab") await p.screenshot({ path: "booking-request.png" });
      for (const [i, role] of roles.entries()) {
        const reviewer = await browser.newPage({
          baseURL: origin,
          viewport: { width: 390, height: 844 },
        });
        try {
          await login(reviewer, role);
          const b = (await view(reviewer, id)).requests.find(
            (b) => b.id === id,
          )!;
          expect(b.status).toBe("pending");
          expect(b.chain[b.step].role).toBe(
            role === "resource" ? "resource-admin" : role,
          );
          expect(await slots(p, venue, day)).toContainEqual(
            expect.objectContaining({ kind: "held" }),
          );
          await reviewer.goto("/workflow/requests/" + id);
          await reviewer
            .getByRole("dialog")
            .getByRole("button", { name: /^Approve/ })
            .click();
          await expect(reviewer.getByRole("dialog")).toHaveCount(0);
          if (venue === "ana")
            await reviewer.screenshot({
              path: "booking-approval-" + (i + 1) + ".png",
            });
        } finally {
          await reviewer.close();
        }
      }
      const final = await view(p, id),
        b = final.requests.find((b) => b.id === id)!;
      expect(b.status).toBe("confirmed");
      expect(b.eventId).toBeTruthy();
      expect(
        final.audit.filter((a) => a.requestId === id && a.action === "approve"),
      ).toHaveLength(roles.length);
      expect(await slots(p, venue, day)).toContainEqual(
        expect.objectContaining({ kind: "booked" }),
      );
      await p.close();
    },
  );
}
test("S6 faculty and HOD decline release holds and record reason", async ({
  page,
}) => {
  for (const [day, actor] of [
    [14, "faculty"],
    [15, "hod"],
  ] as const) {
    await login(page, "isha");
    const { id } = await ok(await command(page, submission(day)));
    if (actor === "hod") {
      await login(page, "faculty");
      await ok(await decision(page, id));
    }
    await login(page, actor);
    await ok(await decision(page, id, "decline"));
    await login(page, "isha");
    const v = await view(page, id);
    const b = v.requests.find((b) => b.id === id)!;
    expect(b.status).toBe("declined");
    expect(b.eventId).toBeFalsy();
    expect(
      v.audit.find((a) => a.requestId === id && a.action === "decline")?.reason,
    ).toBe("Reviewed the booking purpose");
    expect(await slots(page, "lab", day)).toEqual([]);
  }
});
test("S7 competing clubs and adjacent slot", async ({ page, browser }) => {
  const other = await browser.newPage({ baseURL: origin });
  await login(page, "isha");
  await login(other, "member");
  const pair = await Promise.all([
    command(page, submission(16)),
    command(other, submission(16, "lab", "Nature forum", "nature")),
  ]);
  expect(pair.map((r) => r.status()).sort()).toEqual([200, 409]);
  await ok(
    await command(
      page,
      submission(16, "lab", "Adjacent forum", "ieee", 18, 20),
    ),
  );
  const rejected = await pair.find((r) => r.status() === 409)!.text();
  console.log("Conflict response", rejected);
  expect(rejected).toMatch(/next free|alternative|available at/i);
  await other.close();
});
test("S8 rejects unauthorized commands at HTTP boundary", async ({ page }) => {
  await login(page, "asha");
  expect((await command(page, submission(17))).status()).toBe(403);
  await login(page, "isha");
  const { id } = await ok(await command(page, submission(17)));
  expect((await decision(page, id)).status()).toBe(403);
  await login(page, "hod");
  const early = await decision(page, id);
  expect(early.status()).toBe(403);
  expect((await early.json()).error.code).toBe("WRONG_STEP");
  await login(page, "faculty");
  await ok(await decision(page, id));
  expect([403, 409]).toContain((await decision(page, id)).status());
});
for (const day of [21, 22, 23]) {
  test(
    "S3 S4 S11 live calendars, draft, publish and feed run " + (day - 20),
    async ({ browser }) => {
      const actor = async (user: string) => {
        const p = await browser.newPage({
          baseURL: origin,
          viewport: { width: 390, height: 844 },
        });
        await login(p, user);
        return p;
      };
      const [lead, faculty, hod, student, other, feed] = await Promise.all(
        ["isha", "faculty", "hod", "asha", "member", "asha"].map(actor),
      );
      const title = "Research forum " + day;
      try {
        await Promise.all(
          [student, other].map(async (p) => {
            await p.goto("/book/lab/slot");
            await p.locator('[data-date="' + date(day) + '"]').click();
          }),
        );
        await feed.goto("/home");
        await lead.goto("/club/bookings");
        const card = lead
          .locator(".staff-booking-card")
          .filter({ hasText: title });
        const submitted = performance.now();
        const { id } = await ok(
          await command(lead, submission(day, "lab", title)),
        );
        await Promise.all(
          [student, other].map(async (p) => {
            await expect(
              p.getByText("Pending hold", { exact: true }),
            ).toBeVisible();
            console.log(
              "HELD_MS",
              day,
              p === student ? "student" : "unrelated lead",
              Math.round(performance.now() - submitted),
            );
            expect(await slots(p, "lab", day)).toContainEqual(
              expect.objectContaining({ kind: "held" }),
            );
          }),
        );
        await ok(await decision(faculty, id));
        await expect(card).toContainText("Waiting on HOD");
        const start = performance.now();
        const approved = await ok(await decision(hod, id));
        async function measured(check: Promise<void>) {
          await check;
          return Math.round(performance.now() - start);
        }
        const [tracker, calendar, otherCalendar] = await Promise.all([
          measured(expect(card).toContainText("Confirmed")),
          ...[student, other].map((p) =>
            measured(
              expect(
                p.getByText("Confirmed booking", { exact: true }),
              ).toBeVisible(),
            ),
          ),
        ]);
        console.log("TIMING", day, { tracker, calendar, otherCalendar });
        for (const p of [student, other]) {
          expect(await slots(p, "lab", day)).toContainEqual(
            expect.objectContaining({ kind: "booked" }),
          );
          const session = await (
            await p.request.get("/api/session?eventId=" + approved.eventId)
          ).json();
          expect(
            session.state.events.some(
              (e: { id: string }) => e.id === approved.eventId,
            ),
          ).toBe(false);
        }
        if (day === 21) {
          await lead.screenshot({ path: "booking-confirmed.png" });
          await student.screenshot({ path: "booking-calendar.png" });
        }
        await card.getByRole("link", { name: "Create event post" }).click();
        await expect(lead.getByLabel("Event title")).toHaveValue(title);
        await lead
          .getByLabel(/Short caption/)
          .fill("Campus research presentations.");
        await lead.getByLabel("Entry rules").fill("Bring your student ID");
        await lead.getByLabel("Contact or organiser help").fill("Contact IEEE");
        await lead.getByRole("button", { name: /Next.*poster/i }).click();
        await lead
          .getByRole("button", { name: /Next.*publish confirmation/i })
          .click();
        const published = performance.now();
        await lead
          .getByRole("button", { name: "Publish to college feed" })
          .click();
        const event = feed
          .locator(".card")
          .filter({
            has: feed.getByRole("heading", { name: title, exact: true }),
          })
          .first();
        await expect(event).toContainText("Venue confirmed");
        const feedMs = Math.round(performance.now() - published);
        console.log("FEED_MS", day, feedMs);
        expect(
          Math.max(tracker, calendar, otherCalendar, feedMs),
        ).toBeLessThanOrEqual(10000);
        if (day === 21)
          await feed.screenshot({ path: "booking-published.png" });
        await event
          .getByRole("button", { name: "Register", exact: true })
          .click();
        await feed.getByRole("checkbox").check();
        await feed
          .getByRole("button", { name: "Confirm registration" })
          .click();
        await expect
          .poll(async () => {
            const { state } = await (
              await feed.request.get("/api/session?eventId=" + approved.eventId)
            ).json();
            expect(
              state.registrations.some(
                (r: { eventId: string; status: string }) =>
                  r.eventId === approved.eventId && r.status === "registered",
              ),
            ).toBe(true);
            return state.notifications.filter(
              (n: { eventId: string }) => n.eventId === approved.eventId,
            ).length;
          })
          .toBe(1);
      } finally {
        await Promise.all(
          [lead, faculty, hod, student, other, feed].map((p) => p.close()),
        );
      }
    },
  );
}
test("S5 reviewer and intermediate lead notices", async ({ page, browser }) => {
  const faculty = await browser.newPage({
    baseURL: origin,
    viewport: { width: 390, height: 844 },
  });
  const hod = await browser.newPage({
    baseURL: origin,
    viewport: { width: 390, height: 844 },
  });
  await login(faculty, "faculty");
  await login(hod, "hod");
  await Promise.all([faculty, hod].map((p) => p.goto("/workflow/queue")));
  const count = (p: Page) => p.getByRole("link", { name: /^Bookings \d+$/ });
  const facultyCount = Number((await count(faculty).innerText()).split(" ")[1]);
  const hodCount = Number((await count(hod).innerText()).split(" ")[1]);
  await login(page, "isha");
  const { id } = await ok(await command(page, submission(25)));
  async function notices(user: string) {
    await login(page, user);
    const response=await page.request.get("/api/account/notifications");
    expect(response.ok()).toBe(true);
    const {items}=await response.json();
    return items.filter((n:{href:string})=>n.href==="/workflow/requests/"+id);
  }
  await expect(count(faculty)).toHaveText("Bookings " + (facultyCount + 1));
  expect
    .soft(await notices("faculty"), "Faculty request notice")
    .toHaveLength(1);
  await ok(await decision(page, id));
  await expect(count(hod)).toHaveText("Bookings " + (hodCount + 1));
  await expect(count(faculty)).toHaveText("Bookings " + facultyCount);
  expect.soft(await notices("hod"), "HOD next-step notice").toHaveLength(1);
  expect.soft(await notices("isha"), "Lead decision notice").toHaveLength(1);
  await hod.getByRole("link",{name:"Notifications, unread"}).click();
  const recipientNotice=hod.locator(".card").filter({has:hod.getByRole("heading",{name:submission(25).eventName,exact:true})});
  await recipientNotice.getByRole("button",{name:"Mark read"}).click();
  await expect(recipientNotice.getByText("Read",{exact:true})).toBeVisible();
  await recipientNotice.getByRole("link",{name:"View details"}).click();
  await expect(hod).toHaveURL(origin+"/workflow/requests/"+id);
  await faculty.close();
  await hod.close();
});
test("S11 idle open staff tab requests per minute", async ({ page }) => {
  await login(page, "faculty");
  await page.goto("/workflow/queue");
  await expect(page.getByRole("heading", { name: "Approvals" })).toBeVisible();
  await page.waitForResponse((r) => r.url().endsWith("/api/booking-revision"));
  await page.waitForTimeout(500);
  const urls: string[] = [];
  page.on("request", (r) => {
    const pathname = new URL(r.url()).pathname;
    if (pathname.startsWith("/api/")) urls.push(pathname);
  });
  await page.waitForTimeout(60000);
  console.log("IDLE_60S", urls.length, urls);
  expect(urls.length).toBeGreaterThan(0);
  expect(urls.every((p) => p === "/api/booking-revision")).toBe(true);
});
test("S12 offline observer and repeated request recover", async ({
  browser,
  page,
}) => {
  await login(page, "isha");
  await page.goto("/club/bookings");
  const writer = await browser.newPage({ baseURL: origin });
  await login(writer, "isha");
  await page.context().setOffline(true);
  const data = { ...submission(26), key: randomUUID() };
  const [r1, r2] = await Promise.all([
    command(writer, data),
    command(writer, data),
  ]);
  expect((await ok(r1)).id).toBe((await ok(r2)).id);
  await page.waitForTimeout(10000);
  await page.context().setOffline(false);
  await expect(
    page.locator(".staff-booking-card").filter({ hasText: data.eventName }),
  ).toHaveCount(1, { timeout: 30000 });
  await page.context().clearCookies();
  await expect(page).toHaveURL(/__preview\/workspace/, { timeout: 20000 });
  await page.locator("button[name=user][value=isha]:visible").click();
  await expect(page).toHaveURL(/\/club\/bookings$/);
  await writer.close();
});
test("S9 override preserves registration and delivers once; elapsed deadline releases hold", async ({
  page,
}) => {
  await login(page, "isha");
  const { id } = await ok(await command(page, submission(27)));
  await login(page, "faculty");
  await ok(await decision(page, id));
  await login(page, "hod");
  const booking = await ok(await decision(page, id));
  await login(page, "isha");
  const eventId = booking.eventId!;
  async function session() {
    return (await page.request.get("/api/session?eventId=" + eventId)).json();
  }
  async function mutate(operation: string, args: unknown[]) {
    const r = await page.request.post("/api/mutations", {
      headers: {
        Origin: origin,
        "X-CampusEvent-CSRF": "same-origin",
        "Idempotency-Key": randomUUID(),
      },
      data: { operation, args },
    });
    expect(r.ok(), await r.text()).toBe(true);
  }
  const event = (await session()).state.events.find(
    (e: { id: string }) => e.id === eventId,
  );
  const { inputFromEvent } =
    await import("../src/features/events/eventQueries");
  await mutate("saveDraft", [
    eventId,
    {
      ...inputFromEvent(event),
      caption: "Meet the research teams.",
      description: "Presentations and discussion for students.",
      entryRules: "Student ID",
      contact: "Ask IEEE",
    },
    event.details.revision,
  ]);
  await mutate("publish", [eventId]);
  await login(page, "asha");
  await mutate("register", [eventId, true]);
  await login(page, "resource");
  const block = {
    kind: "block",
    key: randomUUID(),
    venueId: "lab",
    date: date(27),
    start: 16,
    end: 18,
    label: "Semester exam",
    reason: "Required exam timetable",
    override: true,
    affected: [id + "@" + booking.revision],
  };
  await ok(await command(page, block));
  await ok(await command(page, block));
  await login(page, "asha");
  const { state } = await session();
  expect(
    state.events.find((e: { id: string }) => e.id === eventId).details
      .venueState,
  ).toBe("changed");
  expect(state.registrations).toContainEqual(
    expect.objectContaining({ eventId, status: "registered" }),
  );
  expect(
    state.notifications.filter(
      (n: { eventId: string; title: string }) =>
        n.eventId === eventId && n.title.includes("Venue changed"),
    ),
  ).toHaveLength(1);
  await login(page, "isha");
  const pending = await ok(await command(page, submission(28)));
  // Unit tests advance the service clock. Here only the isolated fixture deadline is moved.
  const db = new DatabaseSync(process.env.CAMPUS_EVAL_FIXTURE!);
  try {
    const past = new Date(Date.now() - 1000).toISOString();
    db.prepare(
      "UPDATE booking_requests SET expires_at=?,data=json_set(data,'$.expiresAt',?) WHERE id=?",
    ).run(past, past, pending.id);
  } finally {
    db.close();
  }
  expect(await slots(page, "lab", 28)).toEqual([]);
  await slots(page, "lab", 28);
  const v = await view(page, pending.id);
  expect(
    v.audit.filter((a) => a.requestId === pending.id && a.action === "expire"),
  ).toHaveLength(1);
  const reminders = v.notices.filter((n) =>
    n.id.startsWith("reminder:" + pending.id + ":"),
  );
  expect(reminders.length).toBeGreaterThan(0);
  expect(new Set(reminders.map((n) => n.id)).size).toBe(reminders.length);
});
test("S10 personal histories and captured audit agree", async ({ page }) => {
  await login(page, "faculty");
  const { id } = await ok(await command(page, submission(29)));
  const v = await view(page, id);
  const b = v.requests.find((b) => b.id === id)!;
  expect(b.chain[b.step].role).toBe("hod");
  expect((await decision(page, id)).ok()).toBe(false);
  await login(page, "hod");
  await ok(await decision(page, id));
  await page.goto("/workflow/queue/history");
  await expect(page.getByRole("heading", { name: b.eventName })).toBeVisible();
  const history = await (
    await page.request.get("/api/staff/history?tab=decisions")
  ).json();
  expect(history.items).toContainEqual(
    expect.objectContaining({
      request: id,
      status: "approve",
      detail: "Reviewed the booking purpose",
    }),
  );
  await login(page, "faculty");
  await page.goto("/workflow/queue/history");
  await page.getByRole("button", { name: "Requested by me" }).click();
  await expect(page.getByRole("heading", { name: b.eventName })).toBeVisible();
  const requested = await (
    await page.request.get("/api/staff/history?tab=requested")
  ).json();
  expect(requested.items).toContainEqual(
    expect.objectContaining({ request: id, status: "confirmed" }),
  );
  await login(page, "isha");
  await page.goto("/workflow/requests/" + id);
  await expect(
    page.getByText("Reviewed the booking purpose", { exact: true }),
  ).toBeVisible();
  const chain = await view(page, id);
  for (const action of ["requested by", "submit", "approve"]) {
    const a = chain.audit.find(
      (a) => a.requestId === id && a.action === action,
    );
    expect(a?.actorId).toBeTruthy();
    expect(a?.reason).toBeTruthy();
    expect(Date.parse(a!.occurredAt)).toBeGreaterThan(0);
  }
});
test("S8 other lead cannot edit or publish, outsider cannot read or decide", async ({
  page,
}) => {
  await login(page, "isha");
  const { id } = await ok(await command(page, submission(32)));
  await login(page, "faculty");
  await ok(await decision(page, id));
  await login(page, "hod");
  const { eventId } = await ok(await decision(page, id));
  await login(page, "member");
  for (const operation of ["saveDraft", "publish"]) {
    const r = await page.request.post("/api/mutations", {
      headers: {
        Origin: origin,
        "X-CampusEvent-CSRF": "same-origin",
        "Idempotency-Key": randomUUID(),
      },
      data: {
        operation,
        args: operation === "publish" ? [eventId] : [eventId, {}, 1],
      },
    });
    expect(r.status()).toBe(403);
  }
  const db = new DatabaseSync(process.env.CAMPUS_EVAL_FIXTURE!);
  try {
    db.exec(
      "BEGIN; INSERT INTO colleges VALUES('other','Other test college',1,0); INSERT INTO college_memberships VALUES('other','member',2,1); UPDATE college_memberships SET active=0 WHERE college_id='preview' AND user_id='member'; COMMIT;",
    );
    const session = await (await page.request.get("/api/session")).json();
    expect(
      session.state.events.some((e: { id: string }) => e.id === eventId),
    ).toBe(false);
    const info = await page.request.get("/api/bookings/availability", {
      params: { venueId: "lab", date: date(32) },
    });
    expect(info.status()).toBe(404);
    const attempt = await command(page, {
      kind: "decide",
      id,
      expectedRevision: 1,
      stepId: "faculty",
      decision: "approve",
      reason: "Outside college",
    });
    expect([403, 404]).toContain(attempt.status());
  } finally {
    db.exec(
      "UPDATE college_memberships SET active=1 WHERE college_id='preview' AND user_id='member'; DELETE FROM college_memberships WHERE college_id='other'; DELETE FROM colleges WHERE id='other';",
    );
    db.close();
  }
});
test("S12 repeated Hold and Approve clicks persist one request and decision", async ({
  page,
}) => {
  await login(page, "isha");
  await page.goto("/workflow/book");
  await page
    .getByRole("combobox", { name: "Venue", exact: true })
    .selectOption("lab");
  const title = "Double click research forum";
  await page.getByLabel("Event name").fill(title);
  await page
    .getByLabel("Event purpose")
    .fill("Research demonstrations for students");
  await page.getByRole("button", { name: "Choose date and time" }).click();
  await page.locator('[data-date="' + date(33) + '"]').click();
  const hold = page.getByRole("button", { name: "Hold slot and request" });
  await expect(hold).toBeEnabled();
  await hold.evaluate((el: HTMLButtonElement) => {
    el.click();
    el.click();
  });
  await expect(page).toHaveURL(/workflow\/requests\//);
  const id = page.url().split("/").at(-1)!;
  await login(page, "faculty");
  await page.goto("/workflow/requests/" + id);
  const approve = page
    .getByRole("dialog")
    .getByRole("button", { name: "Approve", exact: true });
  await approve.evaluate((el: HTMLButtonElement) => {
    el.click();
    el.click();
  });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await login(page, "isha");
  const state = await view(page, "");
  expect(state.requests.filter((b) => b.eventName === title)).toHaveLength(1);
  expect(
    state.audit.filter((a) => a.requestId === id && a.action === "approve"),
  ).toHaveLength(1);
});
