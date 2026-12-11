import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
const out = path.resolve(
  process.env.CAMPUS_EVIDENCE_DIR ?? "../club-redesign/after",
  "club",
);
const role = async (p: Page, r: string) => {
  await p.goto("/demo/workspace");
  await p.getByLabel("Simulated role").selectOption(r);
};
async function capture(p: Page, name: string) {
  await p.waitForLoadState("networkidle");
  await mkdir(out, { recursive: true });
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.join(out, name + ".png") });
  const issues = (
    await new AxeBuilder({ page: p })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze()
  ).violations;
  await writeFile(
    path.join(out, name + "-axe.json"),
    JSON.stringify(issues, null, 2),
  );
  expect
    .soft(
      issues.map((i) => i.id),
      name,
    )
    .toEqual([]);
  expect
    .soft(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      name,
    )
    .toBe(true);
}
test("lead navigation, attendance simulation and faculty decisions", async ({
  page,
}) => {
  test.setTimeout(150000);
  await page.clock.setFixedTime(new Date("2026-11-12T10:30:00+05:30"));
  const api: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/")) api.push(r.url());
  });
  await role(page, "lead");
  await page.getByRole("link", { name: "Open club dashboard" }).click();
  await capture(page, "02-overview");
  const nav = page.getByRole("navigation", { name: "Club navigation" });
  await nav.getByText("Events").click();
  await capture(page, "03-events");
  for (const f of [
    "Published",
    "Drafts",
    "Closed",
    "Cancelled",
    "Archived",
    "All",
  ])
    await page.getByRole("button", { name: new RegExp("^" + f + " ") }).click();
  await page.getByRole("button", { name: "+ New post" }).click();
  await capture(page, "05-create-menu");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await nav.getByText("Bookings").click();
  await expect(
    page.getByRole("link", { name: /View chain and history/ }).first(),
  ).toBeVisible();
  await capture(page, "04-bookings");
  for (const f of ["Pending", "Confirmed", "Past", "All"])
    await page.getByRole("button", { name: new RegExp("^" + f + " ") }).click();
  await nav.getByText("Volunteers").click();
  await page.getByRole("link", { name: "attendance", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Set up attendance" }),
  ).toBeVisible();
  await capture(page, "06-volunteers-attendance");
  await page.getByRole("link", { name: "Set up attendance" }).click();
  await capture(page, "11-setup-attendance");
  await page.getByRole("button", { name: "Save attendance setup" }).click();
  await expect(
    page.getByText("Attendance setup saved.", { exact: true }),
  ).toBeVisible();
  await page.getByText("Local demo simulator").click();
  await page.getByRole("button", { name: "Open check-in" }).click();
  await page.getByRole("button", { name: "Simulate arrivals" }).click();
  await expect(
    page.getByText("Saved in this demo.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Preview volunteer view" }).click();
  await page.getByRole("button", { name: "Send spot check" }).click();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await page.goto("/demo/club/volunteers/attendance/stage/live");
  await capture(page, "07-live-attendance");
  await page.getByRole("button", { name: /Meera Iyer/ }).click();
  await capture(page, "08-volunteer-actions");
  await page.getByRole("link", { name: "Assign an off-site task" }).click();
  await expect(page.getByLabel("Purpose")).toBeVisible();
  await capture(page, "09-offsite-task");
  await page.getByLabel("Purpose").fill("Collect banners");
  await page.getByLabel("Leaves at").fill("15:00");
  await page.getByLabel("Back by").fill("15:30");
  await page
    .getByRole("button", { name: "Send to faculty coordinator" })
    .click();
  await expect(page.getByText(/Sent to faculty/)).toBeVisible();
  await page.goto("/demo/club/volunteers/attendance/stage/door");
  await capture(page, "12-door-qr");
  await page.goto("/demo/club/volunteers/attendance/ushers/live");
  await page.getByText("Local demo simulator").click();
  await page
    .getByRole("button", { name: "Simulate spot-check replies" })
    .click();
  await page.getByRole("button", { name: "End shift" }).click();
  await expect(page.getByText(/Shift ended. Review the list/)).toBeVisible();
  await page.goto("/demo/club/volunteers/attendance/ushers/review");
  await capture(page, "10-review-submit");
  await page.getByRole("button", { name: /Meera Iyer/ }).click();
  await page.getByRole("button", { name: "Add a note for faculty" }).click();
  await page
    .getByLabel("Context for faculty")
    .fill("Shift ended before arrival");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page
    .getByRole("button", { name: "Submit to faculty coordinator" })
    .click();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Submit to faculty coordinator" }),
  ).toBeDisabled();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Submit to faculty coordinator" }),
  ).toBeDisabled();
  await role(page, "faculty");
  await page.goto("/demo/workflow/attendance");
  await expect(page.getByText(/Shift ended before arrival/)).toBeVisible();
  for (const title of [/Collect banners/, /Confirm submitted list/]) {
    const card = page
      .locator(".card")
      .filter({ has: page.getByRole("heading", { name: title }) });
    await card.getByRole("button", { name: "Approve" }).click();
    await expect(card.getByText(/· approved/)).toBeVisible();
  }
  await role(page, "lead");
  await page.goto("/demo/club/volunteers?tab=attendance");
  await expect(
    page.getByText("Faculty confirmed", { exact: true }),
  ).toHaveCount(2);
  expect(api).toEqual([]);
});
for (const width of [358, 390, 1280])
  test("workspace fits and supports keyboard at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await role(page, "lead");
    for (const route of [
      "overview",
      "events",
      "bookings",
      "volunteers?tab=roles",
      "volunteers?tab=applicants",
      "volunteers?tab=attendance",
      "volunteers/attendance/stage/live",
      "volunteers/attendance/ushers/setup",
      "volunteers/attendance/stage/off-site/new",
      "volunteers/attendance/crew/review",
      "volunteers/attendance/stage/door",
    ]) {
      await page.goto("/demo/club/" + route);
      await page.getByRole("heading", { level: 1 }).first().waitFor();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        route,
      ).toBe(true);
    }
    await page.goto("/demo/club/overview");
    const switcher = page.getByRole("button", { name: /Switch club/ });
    await switcher.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Tab");
      expect(
        await page.evaluate(
          () =>
            !!document.activeElement?.closest("dialog") ||
            document.activeElement === document.body,
        ),
      ).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(switcher).toBeFocused();
  });
test("shared attendance reads managed shifts without sending an attendance write", async ({
  page,
}) => {
  await page.goto(
    "/signin-with-chatgpt?return_to=" +
      encodeURIComponent("/club/volunteers?tab=attendance"),
  );
  await page.getByLabel("Test account").selectOption("lead-a");
  const writes: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/") && r.method() !== "GET")
      writes.push(r.url());
  });
  await page
    .getByRole("button", { name: "Continue in local test mode" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Attendance check-in is coming later" }),
  ).toBeVisible();
  await expect(page.getByText("Local demo simulator")).toHaveCount(0);
  await expect(page.getByText("Loading accepted shifts…")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("a club publishes the draft from a confirmed booking", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-11-12T10:30:00+05:30"));
  await role(page, "lead");
  await page.goto("/demo/club/bookings");
  const request = page
    .locator(".staff-booking-card")
    .filter({ hasText: "Seminar on sustainable design" });
  const detail = await request
    .getByRole("link", { name: /View chain/ })
    .getAttribute("href");
  expect(detail).toBeTruthy();
  for (const reviewer of ["faculty", "resource-admin"]) {
    await role(page, reviewer);
    await page.goto(detail!);
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: /^Approve/ }).click();
    await expect(sheet).toHaveCount(0);
  }
  await role(page, "lead");
  await page.goto("/demo/club/overview");
  await page.getByRole("link", { name: /drafts to finish/ }).click();
  await expect(
    page.getByRole("heading", { name: "Seminar on sustainable design" }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Club navigation" })
    .getByText("Bookings")
    .click();
  await request.getByRole("link", { name: "Create event post" }).click();
  await page
    .getByLabel(/Short caption/)
    .fill("A campus forum on sustainable design.");
  await page.getByLabel("Entry rules").fill("Bring a student ID");
  await page
    .getByLabel("Contact or organiser help")
    .fill("Ask the organising club");
  await page.getByRole("button", { name: /Next.*poster/i }).click();
  await page
    .getByRole("button", { name: /Next.*publish confirmation/i })
    .click();
  await page.getByRole("button", { name: "Publish to demo feed" }).click();
  await page.getByRole("button", { name: "Manage event", exact: true }).click();
  await page.waitForURL(/\/club\/posts\/[^/]+$/);
  await page.goto("/demo/club/events");
  await page.getByRole("button", { name: /Published/ }).click();
  await expect(
    page.getByRole("heading", { name: "Seminar on sustainable design" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /New post/ }).click();
  await page.getByRole("button", { name: /Post an event/ }).click();
  await expect(page.getByLabel("Event title")).toBeVisible();
});
