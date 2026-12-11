import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
const out = path.resolve(
  process.env.CAMPUS_EVIDENCE_DIR ?? "../m5-account-admin/browser",
);
async function login(page: Page, user: string, to: string) {
  await page.goto("/signin-with-chatgpt?return_to=" + encodeURIComponent(to));
  await page.getByRole("combobox", { name: "Test account" }).selectOption(user);
  await page
    .getByRole("button", { name: "Continue in local test mode" })
    .click();
}
async function shot(page: Page, name: string) {
  await mkdir(out, { recursive: true });
  await page.screenshot({ path: path.join(out, name + ".png"), type: "png" });
}
async function ready(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
}
async function axe(page: Page, name: string) {
  await ready(page);
  const results = await new AxeBuilder({ page }).analyze();
  await mkdir(out, { recursive: true });
  await writeFile(
    path.join(out, "axe-" + name + ".json"),
    JSON.stringify(results.violations, null, 2),
  );
  const keyboard = [];
  const seen = new Set<number>();
  for (let n = 0; n < 140; n++) {
    await page.keyboard.press("Tab");
    const focus = await page.evaluate(() => {
      const e = document.activeElement as HTMLElement;
      if (!e || e === document.body) return null;
      const nodes = [
        ...document.querySelectorAll(
          "a,button,input,select,textarea,summary,[tabindex]",
        ),
      ];
      const r = e.getBoundingClientRect(),
        label =
          e instanceof HTMLInputElement &&
          ["checkbox", "radio"].includes(e.type)
            ? e.closest("label")?.getBoundingClientRect()
            : null;
      return {
        index: nodes.indexOf(e),
        tag: e.tagName,
        name:
          e.getAttribute("aria-label") ||
          e.textContent?.trim().slice(0, 100) ||
          e.getAttribute("name") ||
          e.getAttribute("type"),
        outline: getComputedStyle(e).outline,
        visibleFocus: e.matches(":focus-visible"),
        height: label?.height ?? r.height,
        width: label?.width ?? r.width,
        clearsNavigation: (() => {
          const nav = document.querySelector(".bottom-nav");
          return (
            !nav ||
            !!e.closest('dialog,[role="dialog"]') ||
            nav.contains(e) ||
            r.bottom <= nav.getBoundingClientRect().top + 0.1
          );
        })(),
      };
    });
    if (!focus) continue;
    if (seen.has(focus.index)) break;
    seen.add(focus.index);
    keyboard.push(focus);
    expect(focus.visibleFocus).toBe(true);
    expect(focus.outline).not.toContain("none");
    expect(focus.height).toBeGreaterThanOrEqual(43.9);
    expect(focus.width).toBeGreaterThanOrEqual(43.9);
    expect(focus.clearsNavigation).toBe(true);
  }
  await writeFile(
    path.join(out, "keyboard-" + name + ".json"),
    JSON.stringify(keyboard, null, 2),
  );
  expect(
    results.violations.map((x) => ({
      id: x.id,
      impact: x.impact,
      nodes: x.nodes.map((n) => ({
        target: n.target,
        summary: n.failureSummary,
      })),
    })),
  ).toEqual([]);
  await shot(page, "keyboard-final-" + name);
  await page.evaluate(() => {
    (document.activeElement as HTMLElement)?.blur();
    for (const e of document.querySelectorAll<HTMLElement>("*")) {
      e.scrollLeft = 0;
      e.scrollTop = 0;
    }
    window.scrollTo(0, 0);
  });
}
const browserErrors = new Map<
  string,
  { runtime: string[]; console: string[] }
>();
test.beforeEach(async ({ page }, info) => {
  const errors = { runtime: [] as string[], console: [] as string[] };
  browserErrors.set(info.testId, errors);
  page.on("pageerror", (e) => errors.runtime.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.console.push(m.text());
  });
});
test.afterEach(async ({}, info) => {
  const errors = browserErrors.get(info.testId)!;
  await mkdir(out, { recursive: true });
  await writeFile(
    path.join(
      out,
      "console-" +
        info.title.replace(/[^a-z0-9-]/gi, "-").slice(0, 150) +
        ".json",
    ),
    JSON.stringify(errors, null, 2),
  );
  expect(errors.runtime).toEqual([]);
  const allowedCodes = /busy retries|busy exhaustion/.test(info.title)
    ? [503]
    : /sign-in rejects|expired session|public deletion/.test(info.title)
      ? [401, 403]
      : [];
  expect(
    errors.console.filter(
      (message) =>
        !allowedCodes.some((code) =>
          new RegExp("Failed to load resource.*" + code).test(message),
        ),
    ),
  ).toEqual([]);
});
test.beforeEach(async ({ request }) => {
  await request.post("/__e2e/reset", {
    headers: { "X-Campus-E2E": "local-fixture" },
  });
});
test("M4 recruitment: create, apply, accept, full role and one venue-change notice", async ({
  page,
}) => {
  await login(page, "lead-a", "/club/volunteering");
  await page
    .getByRole("textbox", { name: "Role title", exact: true })
    .fill("Stage manager");
  await page
    .getByRole("textbox", { name: "Role description" })
    .fill("Coordinate the Campus TechFest stage and help performers.");
  await page.getByRole("spinbutton", { name: "Places" }).fill("1");
  await page.getByRole("button", { name: "Post volunteer call" }).click();
  const rolePath = await page
    .getByRole("link", { name: "View applicants" })
    .getAttribute("href");
  expect(rolePath).toBeTruthy();
  await shot(page, "m4-lead-created-390");
  await login(page, "student-a", "/home");
  await page
    .getByRole("button", { name: "Apply to volunteer", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Withdraw application" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Withdraw application" }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Campus TechFest", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "Event details", exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole("button", { name: "Withdraw application" }),
  ).toBeVisible();
  await login(page, "lead-a", rolePath!);
  await page.getByRole("button", { name: "Accept", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Reason", exact: true })
    .fill("Application reviewed for the stage team.");
  await page
    .getByRole("button", { name: "Accept volunteer", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText("1 of 1 filled", { exact: true })).toBeVisible();
  await login(page, "student-a", "/volunteer");
  await expect(
    page.getByRole("heading", { name: "Next shift", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("0 hours", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Check-in · coming later" }),
  ).toBeDisabled();
  await shot(page, "m4-next-shift-390");
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: /Notifications/ }).click();
  await expect(
    page.getByRole("heading", { name: "Notifications", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", {
      name: "Volunteer application accepted",
      exact: true,
    }),
  ).toHaveCount(1);
  await login(page, "student-b", "/home");
  await expect(
    page.getByRole("button", { name: "All places filled", exact: true }),
  ).toBeDisabled();
  await login(page, "lead-a", "/club/posts/review-event/edit");
  await page
    .getByRole("combobox", { name: "Venue status" })
    .selectOption({ label: "Venue to be confirmed" });
  await page
    .getByRole("button", { name: "Save changes", exact: true })
    .first()
    .click();
  await expect(
    page.getByText("Published changes saved.", { exact: true }),
  ).toBeVisible();
  await page.goto(rolePath!);
  await expect(
    page.getByText("Event changed. The club must review this shift.", {
      exact: true,
    }),
  ).toBeVisible();
  await login(page, "student-a", "/notifications");
  await expect(async () => {
    await page.reload();
    await expect(
      page.getByRole("heading", {
        name: "Volunteer role changed",
        exact: true,
      }),
    ).toHaveCount(1);
  }).toPass({ timeout: 10000 });
  await expect(
    page.getByRole("heading", {
      name: "Volunteer application accepted",
      exact: true,
    }),
  ).toHaveCount(1);
  await shot(page, "m4-notifications-390");
});
test("sign-in rejects a non-college account, preserves destination, profile and deletion flow", async ({
  page,
}) => {
  await page.goto("/sign-in?return_to=/notifications");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page
    .getByRole("combobox", { name: "Test account" })
    .selectOption("personal");
  await page
    .getByRole("button", { name: "Continue in local test mode" })
    .click();
  await expect(page.getByRole("alert")).toContainText("Use your college email");
  await shot(page, "sign-in-noncollege-390");
  await axe(page, "sign-in-noncollege");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page
    .getByRole("combobox", { name: "Test account" })
    .selectOption("student-c");
  await page
    .getByRole("button", { name: "Continue in local test mode" })
    .click();
  await expect(page).toHaveURL(/\/notifications$/);
  await expect(
    page.getByRole("heading", { name: "Registration promoted", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Mark read", exact: true }).click();
  await expect(page.getByText("Read", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Read", { exact: true })).toBeVisible();
  await shot(page, "notifications-390");
  await page.getByRole("link", { name: "Profile", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "student-c", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("ISE", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Delete account", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Delete account", exact: true }),
  ).toBeVisible();
  await axe(page, "deletion-sheet");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Delete account", exact: true }),
  ).toBeFocused();
  await page
    .getByRole("button", { name: "Delete account", exact: true })
    .press("Enter");
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "Delete my account", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Account deleted", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Account deleted", exact: true }),
  ).toBeVisible();
  await shot(page, "account-deleted-390");
  await page.goto("/profile");
  await expect(page.getByRole("alert")).toContainText(
    "This account has been deleted",
  );
});
test("super admin verifies a club, assigns staff and changes settings with refresh and Back", async ({
  page,
}) => {
  await login(page, "super-a", "/admin/clubs");
  const card = page.locator("section.card").filter({
    has: page.getByRole("heading", { name: "Pilot club B", exact: true }),
  });
  await card
    .getByRole("textbox", { name: "Reason for Pilot club B" })
    .fill("Coordinator and club details checked.");
  await card.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Club decision saved.");
  await expect(card.getByText("Verified", { exact: true })).toBeVisible();
  await shot(page, "admin-clubs-390");
  await page.getByRole("link", { name: "Staff roles", exact: true }).click();
  await page
    .getByRole("combobox", { name: "College member" })
    .selectOption("student-b");
  await page
    .getByRole("combobox", { name: "Assigned role" })
    .selectOption("faculty");
  await page
    .getByRole("textbox", { name: "Club scope", exact: true })
    .fill("club-b");
  await page
    .getByRole("textbox", { name: "Assignment reason" })
    .fill("Appointed club faculty coordinator.");
  await page.getByRole("button", { name: "Save staff assignment" }).click();
  await expect(page.getByRole("status")).toHaveText("Staff assignment saved.");
  await shot(page, "admin-staff-390");
  await page
    .getByRole("link", { name: "College settings", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Allowed email domains" })
    .fill("pilot.test");
  await page
    .getByRole("spinbutton", { name: "Request expires after (days)" })
    .fill("2");
  await page
    .getByRole("textbox", { name: "Remind before expiry (minutes)" })
    .fill("120, 30");
  await page
    .getByRole("textbox", { name: "Settings change reason" })
    .fill("College booking policy reviewed.");
  await page.getByRole("button", { name: "Save college settings" }).click();
  await expect(page.getByRole("status")).toHaveText("College settings saved.");
  await page.reload();
  await expect(
    page.getByRole("spinbutton", { name: "Request expires after (days)" }),
  ).toHaveValue("2");
  await shot(page, "admin-settings-390");
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "College setup", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Audit log", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Administration audit log" }),
  ).toBeVisible();
  await expect(
    page.getByText("Coordinator and club details checked.", { exact: true }),
  ).toBeVisible();
});
test("busy retries coalesce double-clicks and retain one idempotency key", async ({
  page,
}) => {
  await login(page, "lead-a", "/club/volunteering");
  let attempts = 0;
  const keys: string[] = [];
  await page.route("**/api/volunteering", async (route) => {
    keys.push(route.request().headers()["idempotency-key"]);
    attempts++;
    if (attempts < 3)
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        headers: { "Retry-After": "1" },
        body: JSON.stringify({
          error: { code: "UNAVAILABLE", message: "Busy" },
        }),
      });
    else await route.continue();
  });
  await page
    .getByRole("textbox", { name: "Role title", exact: true })
    .fill("Overload helper");
  await page
    .getByRole("textbox", { name: "Role description" })
    .fill("Review retry handling without duplicate calls.");
  const submit = page.getByRole("button", { name: "Post volunteer call" });
  await submit.dblclick();
  await expect(
    page.getByText("Busy, trying again", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Saving…", exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole("link", { name: "View applicants" })).toHaveCount(
    1,
  );
  expect(attempts).toBe(3);
  expect(new Set(keys).size).toBe(1);
  await shot(page, "busy-recovered-390");
});
for (const width of [358, 390, 1280])
  test(`keyboard and no overflow at ${width}`, async ({ browser }) => {
    const context = await browser.newContext({
        viewport: { width, height: 844 },
        timezoneId: "Asia/Kolkata",
      }),
      page = await context.newPage();
    await login(page, "student-a", "/profile");
    await ready(page);
    await expect(page.locator("h1")).toHaveText("Profile");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page
      .getByRole("button", { name: "Delete account", exact: true })
      .focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "Delete account", exact: true }),
    ).toBeFocused();
    await shot(page, "profile-" + width);
    await login(page, "super-a", "/admin/staff");
    await ready(page);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await shot(page, "staff-" + width);
    await context.close();
  });
const scans: [string, string, string][] = [
  ["signin", "", "/sign-in"],
  ["home", "student-a", "/home"],
  ["saved", "student-a", "/saved"],
  ["book", "student-a", "/book"],
  ["slot", "student-a", "/book/ana/slot"],
  ["event", "student-a", "/events/review-event"],
  ["volunteer", "student-a", "/volunteer"],
  ["profile", "student-a", "/profile"],
  ["notifications", "student-c", "/notifications"],
  ["club", "lead-a", "/club"],
  ["post-editor", "lead-a", "/club/posts/review-event/edit"],
  ["poster-editor", "lead-a", "/club/posts/review-event/edit?step=poster"],
  ["post-confirmation", "lead-a", "/club/posts/review-event/edit?step=confirm"],
  ["manage-event", "lead-a", "/club/posts/review-event"],
  ["volunteer-call", "lead-a", "/club/volunteering"],
  ["club-bookings", "lead-a", "/workflow/bookings"],
  ["booking-form", "lead-a", "/workflow/book"],
  ["faculty", "faculty-a", "/workflow/queue"],
  ["hod", "hod-a", "/workflow/queue"],
  ["resource", "resource-a", "/workflow/calendar"],
  ["booking-detail", "faculty-a", "/workflow/requests/review-request-0"],
  ["history", "faculty-a", "/workflow/queue/history"],
  ["chains", "super-a", "/workflow/chains"],
  ["admin-clubs", "super-a", "/admin/clubs"],
  ["admin-staff", "super-a", "/admin/staff"],
  ["admin-settings", "super-a", "/admin/settings"],
  ["admin-audit", "super-a", "/admin/audit"],
  ["delete-public", "", "/delete-account"],
  ["privacy", "", "/privacy"],
  ["terms", "", "/terms"],
];
for (const [name, user, route] of scans)
  test("axe " + name, async ({ page, browser }) => {
    if (user) await login(page, user, route);
    else await page.goto(route);
    await axe(page, name);
    await shot(page, name + "-390");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(390);
    for (const width of [358, 1280]) {
      const context = await browser.newContext({
        storageState: await page.context().storageState(),
        viewport: { width, height: 844 },
        timezoneId: "Asia/Kolkata",
      });
      const native = await context.newPage();
      const errors: string[] = [];
      native.on("pageerror", (e) => errors.push(e.message));
      native.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      await native.goto(route);
      await ready(native);
      expect(
        await native.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      const results = await new AxeBuilder({ page: native }).analyze();
      await writeFile(
        path.join(out, "axe-" + name + "-" + width + ".json"),
        JSON.stringify(results.violations, null, 2),
      );
      expect(results.violations).toEqual([]);
      expect(errors).toEqual([]);
      await shot(native, name + "-" + width);
      await context.close();
    }
  });
test("busy exhaustion keeps input and original key for explicit recovery", async ({
  page,
}) => {
  await login(page, "lead-a", "/club/volunteering");
  let attempts = 0;
  const keys: string[] = [];
  await page.route("**/api/volunteering", async (route) => {
    keys.push(route.request().headers()["idempotency-key"]);
    attempts++;
    if (attempts <= 4)
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        headers: { "Retry-After": "0" },
        body: JSON.stringify({
          error: { code: "UNAVAILABLE", message: "Busy" },
        }),
      });
    else await route.continue();
  });
  await page
    .getByRole("textbox", { name: "Role title", exact: true })
    .fill("Recovery helper");
  await page
    .getByRole("textbox", { name: "Role description" })
    .fill("Keep the original intent after retry exhaustion.");
  await page.getByRole("button", { name: "Post volunteer call" }).click();
  await expect(page.getByRole("alert")).toContainText("still busy");
  expect(attempts).toBe(4);
  await expect(
    page.getByRole("textbox", { name: "Role title", exact: true }),
  ).toHaveValue("Recovery helper");
  await page.getByRole("button", { name: "Post volunteer call" }).click();
  await expect(page.getByRole("link", { name: "View applicants" })).toHaveCount(
    1,
  );
  expect(attempts).toBe(5);
  expect(new Set(keys).size).toBe(1);
});
test("bare URL preserves populated demo actions and role switches without any API call", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-11-12T10:30:00+05:30"));
  const apiCalls: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/")) apiCalls.push(r.url());
  });
  await page.goto("/");
  await page.getByRole("link", {name:"Explore demo roles"}).click();
  await page.getByRole("link", {name:"Open student app"}).click();
  await expect(page).toHaveURL(/\/demo\/?$/);
  await expect(
    page.getByRole("heading", { name: "What's on", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Robotics Club", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Register", exact: true })
    .first()
    .click();
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "Confirm registration", exact: true })
    .click();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(
    page.getByRole("button", { name: "Registered", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Apply to volunteer", exact: true })
    .click();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(
    page.getByRole("button", { name: "Applied", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Book", exact: true }).click();
  await page
    .getByRole("button", {
      name: "Check dates for Main Auditorium",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Tue, 17 Nov, 2026, Free", exact: true })
    .click();
  await expect(page.getByText("Students can view availability. Club leads, faculty and HOD can request a venue.")).toBeVisible();
  await expect(page.getByRole("button", {name:"Hold slot and request"})).toHaveCount(0);
  await page.goto("/demo/");
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Registered", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: /Local demo · Asha/ }).click();
  await page
    .getByRole("combobox", { name: "Simulated role" })
    .selectOption("lead");
  await page
    .getByRole("link", { name: "Open club dashboard", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Overview", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Edit post", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "Edit published post", exact: true }),
  ).toBeVisible();
  for (const role of ["faculty", "hod"]) {
    await page.goto("/demo/workspace");
    await page
      .getByRole("combobox", { name: "Simulated role" })
      .selectOption(role);
    await page
      .getByRole("link", { name: "Open booking workspace", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Approvals", exact: true }),
    ).toBeVisible();
  }
  await page.goto("/demo/workspace");
  await page
    .getByRole("link", { name: "Switch back to Student", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Registered", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Applied", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Volunteer", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Volunteering", exact: true }),
  ).toBeVisible();
  await page.goBack();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Registered", exact: true }),
  ).toBeVisible();
  expect(apiCalls).toEqual([]);
});
test("expired session preserves the intended destination", async ({
  page,
  context,
}) => {
  await login(page, "student-a", "/profile?tab=account");
  await expect(
    page.getByRole("heading", { name: "Profile", exact: true }),
  ).toBeVisible();
  await context.clearCookies();
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("Your session expired");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page
    .getByRole("combobox", { name: "Test account" })
    .selectOption("student-a");
  await page
    .getByRole("button", { name: "Continue in local test mode" })
    .click();
  await expect(page).toHaveURL(/\/profile\?tab=account$/);
});
test("public deletion explains retention and lets an authenticated owner delete", async ({
  page,
}) => {
  await page.goto("/delete-account");
  await expect(
    page.getByRole("heading", {
      name: "Delete your CampusEvent account",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Start account deletion" }).click();
  await expect(page).toHaveURL(/sign-in\?return_to=\/delete-account/);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page
    .getByRole("combobox", { name: "Test account" })
    .selectOption("delete-user");
  await page
    .getByRole("button", { name: "Continue in local test mode" })
    .click();
  await page.getByRole("button", { name: "Start account deletion" }).click();
  await expect(page.getByRole("dialog")).toContainText("24 hours");
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "Delete my account", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Account deleted", exact: true }),
  ).toBeVisible();
});
