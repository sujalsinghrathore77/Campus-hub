import { test, expect } from "@playwright/test";
test("S13 local seminar request, two approvals, cross-tab calendar and publication", async ({
  page,
  context,
}) => {
  const role = async (r: string) => {
    await page.goto("/demo/workspace");
    await page.getByLabel("Simulated role").selectOption(r);
  };
  await role("super-admin");
  await page.goto("/demo/workflow/chains");
  await page.getByLabel("Venue approval chain").selectOption("ana");
  await page.getByRole("button", { name: "Remove Block in-charge" }).click();
  await page.getByLabel("Add approval step").selectOption("hod");
  await page.getByRole("button", { name: "Preview chain change" }).click();
  await page.getByRole("button", { name: "Save new chain version" }).click();
  await expect(page.getByText("Version 2", { exact: true })).toBeVisible();
  const date = new Date(Date.now() + 19800000 + 13 * 86400000)
    .toISOString()
    .slice(0, 10);
  const title = "Seminar research forum";
  await role("student");
  const calendar = await context.newPage();
  await calendar.goto("/demo/book/ana/slot");
  await calendar.locator('[data-date="' + date + '"]').click();
  await role("lead");
  await page.goto("/demo/workflow/book");
  await page
    .getByRole("combobox", { name: "Venue", exact: true })
    .selectOption("ana");
  await page.getByLabel("Event name").fill(title);
  await page.getByLabel("Event purpose").fill("Student research presentations");
  await page.getByRole("button", { name: "Choose date and time" }).click();
  await page.locator('[data-date="' + date + '"]').click();
  await page.getByRole("button", { name: "Hold slot and request" }).click();
  await expect(page).toHaveURL(/workflow\/requests\//);
  const detail = page.url();
  await expect(calendar.getByText("Pending hold")).toBeVisible();
  for (const r of ["faculty", "hod"]) {
    await role(r);
    await page.goto("/demo/workflow/queue");
    await page.getByRole("link",{name:"Notifications, unread"}).click();
    const notice=page.locator(".card").filter({has:page.getByRole("heading",{name:title,exact:true})});
    await expect(notice).toContainText("Awaiting your approval");
    await notice.getByRole("button",{name:"Mark read"}).click();
    await notice.getByRole("link",{name:"View details"}).click();
    await expect(page).toHaveURL(detail);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Approve/ })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await expect(calendar.getByText("Confirmed booking")).toBeVisible();
  await role("lead");
  await page.goto("/demo/club/bookings");
  await page
    .locator(".staff-booking-card")
    .filter({ hasText: title })
    .getByRole("link", { name: "Create event post" })
    .click();
  await page
    .getByLabel(/Short caption/)
    .fill("Research project demonstrations.");
  await page.getByLabel("Entry rules").fill("Bring student ID");
  await page.getByLabel("Contact or organiser help").fill("Contact IEEE");
  await page.getByRole("button", { name: /Next.*poster/i }).click();
  await page
    .getByRole("button", { name: /Next.*publish confirmation/i })
    .click();
  await page.getByRole("button", { name: "Publish to demo feed" }).click();
  await page.getByRole("button", { name: "View as student" }).click();
  await expect(
    page.getByText("Venue confirmed", { exact: true }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Confirm registration" }).click();
  await expect(
    page.getByRole("button", { name: "Cancel registration" }),
  ).toBeVisible();
});
