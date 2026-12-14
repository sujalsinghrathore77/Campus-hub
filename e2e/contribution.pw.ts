import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test("HOD assigns students, mentor acknowledges the event, student sees the result", async ({
  page,
}) => {
  const axe = async () => {
    const r = await new AxeBuilder({ page }).analyze();
    expect(
      r.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
    ).toEqual([]);
  };
  async function role(id: string) {
    await page.goto("/demo/workspace");
    await page.getByLabel("Simulated role").selectOption(id);
    await page
      .getByRole("link", { name: /Open (booking workspace|student app)/ })
      .click();
  }
  await role("hod");
  await page
    .getByRole("navigation", { name: "Staff navigation" })
    .getByRole("link", { name: "Profile" })
    .click();
  await page.getByRole("link", { name: "Assign mentors" }).click();
  await page.getByLabel("Asha", { exact: true }).check();
  await page.getByLabel("Ravi", { exact: true }).check();
  await axe();
  await page.getByRole("button", { name: "Assign selected students" }).click();
  await expect(page.getByText("Mentor assignment saved.")).toBeVisible();
  await role("faculty");
  await page
    .getByRole("navigation", { name: "Staff navigation" })
    .getByRole("link", { name: "Mentees" })
    .click();
  await expect(page.getByText("30 students")).toBeVisible();
  await axe();
  await page.getByLabel("Search by name or USN").fill("Asha");
  await page.getByRole("link", { name: /Asha.*verified/ }).click();
  await expect(
    page.getByRole("button", { name: "Confirm all for this event" }),
  ).toBeVisible();
  await axe();
  await page
    .getByRole("button", { name: "Confirm all for this event" })
    .click();
  await expect(
    page.getByText("No results awaiting acknowledgment."),
  ).toBeVisible();
  await role("student");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Profile" })
    .click();
  await expect(
    page.getByText("Mentor acknowledged", { exact: true }),
  ).toBeVisible();
  await axe();
  await page.getByRole("link", { name: "View full record" }).click();
  await page.getByRole("button", { name: "Volunteering", exact: true }).click();
  await expect(page.getByText("Mentor acknowledged")).toBeVisible();
  await axe();
});
