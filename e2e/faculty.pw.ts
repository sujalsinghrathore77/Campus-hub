import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test("faculty books for IEEE, HOD approves, faculty tracks the request", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(120000);
  async function login(p: Page, user: string) {
    await p.goto("/__preview/workspace");
    await p.locator('button[name=user][value="' + user + '"]:visible').click();
    await expect(
      p.getByRole("heading", { name: "Approvals", exact: true }),
    ).toBeVisible();
  }
  async function audit(p: Page) {
    const result = await new AxeBuilder({ page: p }).analyze();
    expect(
      result.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => n.target),
      })),
    ).toEqual([]);
  }
  await login(page, "faculty");
  const nav = page.getByRole("navigation", { name: "Staff navigation" });
  await audit(page);
  await page.getByRole("link", { name: "Attendance", exact: true }).click();
  await expect(
    page.getByText("No attendance lists awaiting confirmation"),
  ).toBeVisible();
  await audit(page);
  await nav.getByRole("link", { name: "Mentees" }).click();
  await expect(page.getByRole("link", { name: "Asha" })).toBeVisible();
  await audit(page);
  await page.getByRole("link", { name: "Asha" }).click();
  await expect(page.getByText("PREVIEW001")).toBeVisible();
  await audit(page);
  await nav.getByRole("link", { name: "Calendar" }).click();
  await expect(
    page.getByRole("link", { name: /Review TechFest/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: /Review TechFest/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close sheet" }).click();
  await nav.getByRole("link", { name: "Calendar" }).click();
  await audit(page);
  await page.getByRole("link", { name: "+ Book venue" }).click();
  await page.getByLabel("Event name").fill("Faculty research forum");
  await page
    .getByLabel("Date", { exact: true })
    .fill(new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10));
  await page.getByLabel("Expected attendees").fill("55");
  await page
    .getByLabel("Purpose")
    .fill("Faculty and student research presentations");
  await expect(page.getByText("Free", { exact: true })).toBeVisible();
  await audit(page);
  await page.getByRole("button", { name: "Hold slot and request" }).click();
  await expect(
    page.getByRole("dialog", { name: "Request sent, pending approval" }),
  ).toBeVisible();
  await audit(page);
  await page.getByRole("link", { name: "Open chain" }).click();
  const ctx = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
  });
  try {
    const hod = await ctx.newPage();
    await login(hod, "hod");
    await expect(hod.getByRole("link", { name: "Mentees" })).toHaveCount(0);
    await hod
      .locator(".staff-request-card")
      .filter({ hasText: "Faculty research forum" })
      .getByRole("link", { name: "Approve" })
      .click();
    await audit(hod);
    await hod
      .getByRole("dialog")
      .getByRole("button", { name: "Approve", exact: true })
      .click();
    await expect(hod.getByRole("dialog")).toHaveCount(0);
    await hod
      .getByRole("navigation", { name: "Staff navigation" })
      .getByRole("link", { name: "Profile" })
      .click();
    await expect(hod.getByRole("heading", { name: "Dr. Rao" })).toBeVisible();
    await audit(hod);
  } finally {
    await ctx.close();
  }
  await nav.getByRole("link", { name: "History" }).click();
  await page.getByRole("button", { name: "Requested by me" }).click();
  await expect(
    page.getByRole("heading", { name: "Faculty research forum" }),
  ).toBeVisible();
  await expect(page.getByText(/Resource admin ·/i)).toBeVisible();
  await audit(page);
  await nav.getByRole("link", { name: "Profile" }).click();
  await expect(
    page.getByRole("heading", { name: "Prof. Kavya" }),
  ).toBeVisible();
  await expect(
    page.getByText("Responsibilities", { exact: true }),
  ).toBeVisible();
  await audit(page);
});
