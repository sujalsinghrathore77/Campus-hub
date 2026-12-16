import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("review an overdue booking and moderate a reported question", async ({
  page,
  browser,
  baseURL,
}) => {
  const student = await browser.newContext({ baseURL });
  const header = { origin: baseURL!, "X-CampusEvent-CSRF": "same-origin" };
  const reset = await student.request.post("/__preview/reset", {
    headers: header,
    form: { confirm: "reset-preview" },
  });
  expect(reset.ok()).toBe(true);
  const signIn = async (user: string) => {
    expect(
      (
        await student.request.post("/__preview/session", {
          headers: header,
          form: { user },
        })
      ).ok(),
    ).toBe(true);
  };
  const mutate = async (operation: string, args: unknown[]) => {
    const response = await student.request.post("/api/mutations", {
      headers: { ...header, "Idempotency-Key": crypto.randomUUID() },
      data: { operation, args },
    });
    expect(response.ok(), await response.text()).toBe(true);
  };
  await signIn("asha");
  await mutate("ask", [
    "review-event",
    "Does the workshop have a group session?",
  ]);
  const session = await (await student.request.get("/api/session")).json();
  const question = session.state.questions.find(
    (q: { text: string }) =>
      q.text === "Does the workshop have a group session?",
  );
  await signIn("member");
  await mutate("report", [question.id, "Please check this workshop question"]);
  const check = async () => {
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => [
        v.id,
        v.nodes.map((n) => n.target),
      ]),
    ).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  };
  const dialog = page.getByRole("dialog");
  async function save(action: string) {
    await dialog
      .getByLabel("Reason", { exact: true })
      .fill("Campus operations review");
    await dialog.getByLabel("Confirm this action").check();
    await dialog.getByRole("button", { name: "Save action" }).click();
    await expect(page.getByText(action + " · Saved")).toBeVisible();
  }
  await page.goto("/__preview/workspace");
  await page.getByRole("button", { name: /Super admin Dr. Sen/ }).click();
  await page
    .getByText("Booking requests waiting over 48 hours")
    .locator("..")
    .getByRole("link")
    .click();
  await expect(
    page.getByRole("button", { name: "Waiting over 48 hours" }),
  ).toHaveAttribute("aria-pressed", "true");
  const booking = page.getByRole("button", { name: "TechFest Opening Night" });
  await expect(booking).toBeVisible();
  await check();
  await booking.click();
  await dialog.getByRole("button", { name: "Remind reviewer" }).click();
  await check();
  await save("Remind reviewer");
  await booking.click();
  await dialog.getByRole("button", { name: "Reassign step" }).click();
  await dialog.getByLabel("Eligible reviewer").selectOption("faculty-alt");
  await save("Reassign step");
  await page.getByRole("link", { name: "Moderation", exact: true }).click();
  const reported = page
    .getByRole("row")
    .filter({ hasText: "Please check this workshop question" });
  await expect(reported).toBeVisible();
  await check();
  await reported.getByRole("button", { name: "Question" }).click();
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await check();
  await save("Remove");
  await page.getByRole("button", { name: "Removed", exact: true }).click();
  await reported.getByRole("button", { name: "Question" }).click();
  await dialog.getByRole("button", { name: "Restore" }).click();
  await save("Restore");
  await page.getByRole("button", { name: "Moderation log" }).click();
  await expect(
    page.getByText("moderation-restore", { exact: true }).first(),
  ).toBeVisible();
  await check();
  await student.close();
});
