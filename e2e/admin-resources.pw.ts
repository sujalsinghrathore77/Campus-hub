import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test("manage a booked resource, settings and audit", async ({
  page,
  request,
  baseURL,
}, info) => {
  test.setTimeout(90000);
  const name = "Seminar suite " + info.project.name;
  const axe = async () => {
    const issues = (await new AxeBuilder({ page }).analyze()).violations;
    expect(issues.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  };
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const card = page.locator(".resource-grid section").filter({ hasText: name });
  async function save() {
    await dialog.getByLabel("Reason", { exact: true }).fill("Repair equipment");
    await dialog.getByLabel("Confirm this change").check();
    await dialog
      .getByRole("button", { name: /Save resource change|Confirm block/ })
      .click();
    await expect(page.getByText("Resource updated.")).toBeVisible();
  }
  await page.goto("/__preview/workspace");
  await page.getByRole("button", { name: /Super admin Dr. Sen/ }).click();
  await page.getByRole("link", { name: "Venues & resources" }).click();
  await expect(
    page.getByText("Main Auditorium", { exact: true }),
  ).toBeVisible();
  await axe();
  await button("+ Add resource").click();
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await axe();
  await save();
  const link = await card
    .getByRole("link", { name: "Edit approval chain" })
    .getAttribute("href");
  const venueId = new URL(link!, baseURL).searchParams.get("venue");
  await card.getByRole("link", { name: "Edit approval chain" }).click();
  await expect(page.getByLabel("Venue approval chain")).toHaveValue(venueId!);
  const selector = page.getByLabel("Add approval step");
  await selector.selectOption("faculty");
  await selector.selectOption("hod");
  await button("Preview chain change").click();
  await button("Save new chain version").click();
  await expect(page.getByText("Version 1", { exact: true })).toBeVisible();
  await page.goto("/admin/venues-resources");
  const day = new Date(Date.now() + 19800000 + 4 * 86400000)
    .toISOString()
    .slice(0, 10);
  const headers = {
    origin: baseURL!,
    "X-CampusEvent-CSRF": "same-origin",
    "Idempotency-Key": crypto.randomUUID(),
  };
  const login = await request.post("/__preview/session", {
    headers,
    form: { user: "isha" },
  });
  expect(login.ok()).toBe(true);
  const booking = await request.post("/api/workflow", {
    headers,
    data: {
      kind: "submit",
      key: crypto.randomUUID(),
      clubId: "ieee",
      purpose: "A seminar on design",
      attendees: 15,
      venueId,
      date: day,
      start: 11,
      end: 12,
      eventName: "Design seminar",
      recruit: false,
    },
  });
  expect(booking.status(), await booking.text()).toBe(200);
  await card.getByRole("button", { name: "Block", exact: true }).click();
  await dialog.getByLabel("From").fill(day);
  await dialog.getByLabel("To", { exact: true }).fill(day);
  await dialog.getByLabel("Note shown to clubs").fill("Projector repair");
  await button("Review affected bookings").click();
  await expect(dialog.getByText(/Design seminar/)).toBeVisible();
  await dialog.getByLabel("Outcome").selectOption("cancel");
  await axe();
  await save();
  await expect(card.getByText(/Blocked until/)).toBeVisible();
  await card.getByRole("button", { name: "Archive" }).click();
  await button("Review affected bookings").click();
  await expect(dialog.getByText(/0 bookings/)).toBeVisible();
  await save();
  await button("Archived").click();
  await card.getByRole("button", { name: "Restore" }).click();
  await save();
  await button("Halls").click();
  await expect(card).toBeVisible();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Short name").fill("PC " + info.project.name);
  await page.getByLabel("Reason", { exact: true }).fill("College shorthand");
  await page.getByLabel("Confirm this change").check();
  await axe();
  await button("Save settings").click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  await page.getByRole("link", { name: "Audit log" }).click();
  await page.getByLabel("Action", { exact: true }).fill("block-resource");
  await page.getByLabel("Entity", { exact: true }).fill(venueId!);
  await button("Apply filters").click();
  await expect(
    page.getByRole("region", { name: "Audit entries" }).locator(".row"),
  ).toHaveCount(1);
  await expect(page.getByText("block-resource", { exact: true })).toBeVisible();
  await axe();
  await button("Details").click();
  await expect(dialog).toContainText("Repair equipment");
  await axe();
});
