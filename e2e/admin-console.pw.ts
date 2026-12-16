import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test("verify club, invite faculty and lead, suspend student", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const name = "Coding Club " + info.project.name;
  const audit = async () => {
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((x) => x.id),
    ).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  };
  const save = async () => {
    await page
      .getByLabel("Reason", { exact: true })
      .fill("Pilot administration check");
    await page.getByLabel("Confirm this change").check();
    await page.getByRole("button", { name: "Save change" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Change saved." }),
    ).toBeVisible();
  };
  await page.goto("/__preview/workspace");
  await page.getByRole("button", { name: /Super admin Dr. Sen/ }).click();
  await expect(page.getByText("Sample data")).toBeVisible();
  await audit();
  await page.getByRole("link", { name: "Clubs", exact: true }).click();
  await page.getByRole("button", { name: "+ Add club" }).click();
  await page.getByLabel("Club name").fill(name);
  await save();
  const club = page.getByRole("button", { name, exact: true });
  await club.click();
  await page.getByRole("button", { name: "Verify club" }).click();
  await save();
  await expect(page.getByRole("row").filter({ has: club })).toContainText(
    "verified",
  );
  await club.click();
  await page.getByRole("button", { name: "Invite club lead" }).click();
  await page.getByLabel("College email").fill("isha@preview.invalid");
  await audit();
  await save();
  await page.getByRole("link", { name: "People", exact: true }).click();
  await page.getByRole("button", { name: "+ Invite staff" }).click();
  await page
    .getByLabel("College email")
    .fill(info.project.name + "@preview.invalid");
  await page.getByLabel("Department", { exact: true }).fill("ISE");
  await save();
  await page.getByRole("button", { name: "Students", exact: true }).click();
  await page
    .getByRole("button", {
      name: info.project.name === "phone" ? "Riya" : "Asha",
      exact: true,
    })
    .click();
  await page.getByRole("button", { name: "Suspend student" }).click();
  await audit();
  await save();
  await expect(
    page.getByRole("row").filter({
      has: page.getByRole("button", {
        name: info.project.name === "phone" ? "Riya" : "Asha",
        exact: true,
      }),
    }),
  ).toContainText("Suspended");
  for (const [path, heading] of [
    ["people?tab=invites", "People"],
    ["people?tab=deletions", "People"],
    ["bookings", "Bookings"],
    ["settings", "Settings"],
    ["audit-log", "Audit log"],
    ["certificates", "Certificates"],
  ]) {
    await page.goto("/admin/" + path);
    await expect(
      page.getByRole("heading", { name: heading, exact: true, level: 1 }),
    ).toBeVisible();
    await expect(page.getByText("Sample data", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: "Loading…" }),
    ).toHaveCount(0);
    await audit();
  }
});
