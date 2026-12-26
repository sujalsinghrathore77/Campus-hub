import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
test("static student, club approval, publication, registration and offline reload", async ({
  page,
  context,
}) => {
  const base = JSON.parse(readFileSync("dist-demo/manifest.webmanifest", "utf8")).scope.replace(/\/$/, ""),
    calls: string[] = [];
  context.on("request", (req) => {
    if (/\/api(?:\/|$)/.test(new URL(req.url()).pathname))
      calls.push(req.url());
  });
  await page.goto(base + "/");
  await expect(
    page.getByText("TechFest Opening Night", { exact: true }).first(),
  ).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener("controllerchange", resolve, {
          once: true,
        }),
      );
  });
  const role = async (value: string) => {
    await page.goto(base + "/workspace");
    await page.getByLabel("Simulated role").selectOption(value);
  };
  await role("lead");
  await page.getByRole("link", { name: "Open club dashboard" }).click();
  await page.goto(base + "/club/bookings");
  const title = "Seminar on sustainable design";
  const request = page
    .locator(".staff-booking-card")
    .filter({ hasText: title });
  const details = await request
    .getByRole("link", { name: /View chain/ })
    .getAttribute("href");
  expect(details).toBeTruthy();
  for (const reviewer of ["faculty", "resource-admin"]) {
    await role(reviewer);
    await page.goto(details!);
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: /^Approve/ }).click();
    await expect(sheet).toHaveCount(0);
  }
  await role("lead");
  await page.goto(base + "/club/bookings");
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
  await page.getByRole("button", { name: "View as student" }).click();
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Confirm registration" }).click();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(
    page.getByRole("button", { name: "Cancel registration", exact: true }),
  ).toBeVisible();
  await context.setOffline(true);
  const navigation = await page.reload();
  expect(navigation?.fromServiceWorker()).toBe(true);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel registration", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Demo controls" }).click();
  await expect(page.getByRole("dialog")).toContainText(/commit [a-f0-9]{12}/);
  page.once("dialog", (d) => d.dismiss());
  await page.getByRole("button", { name: "Reset demo data" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Reset demo data" }).click();
  await expect(page).toHaveURL(new URL(base + "/", page.url()).href);
  await expect(
    page.getByText("TechFest Opening Night", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: title })).toHaveCount(0);
  expect(calls).toEqual([]);
});
