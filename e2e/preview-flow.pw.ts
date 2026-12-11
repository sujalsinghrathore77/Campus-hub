import { test, expect, type Page } from "@playwright/test";
const day = new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10);
async function publish(p: Page) {
  await p.getByRole("button", { name: "Post event", exact: true }).click();
  await p.getByRole("button", { name: /Post an event/ }).click();
  for (const [label, value] of [
    ["Event title", "Hackathon"],
    ["Short caption", "Campus hackathon"],
    ["Full description", "Build projects with other students."],
    ["Event date", day],
    ["Start time", "14:00"],
    ["End time (optional)", "18:00"],
    ["Eligibility details", "College students"],
    ["Entry rules", "Student ID"],
    ["Contact or organiser help", "Ask IEEE"],
  ])
    await p.getByLabel(label, { exact: label !== "Short caption" }).fill(value);
  await p.getByRole("button", { name: /Next: poster/ }).click();
  await p.getByRole("button", { name: /Next: publish confirmation/ }).click();
  await p
    .getByRole("button", { name: /Publish to (college|demo) feed/ })
    .click();
  await expect(
    p.getByRole("heading", { name: "Posted. Students can now see it." }),
  ).toBeVisible();
  await p.getByRole("button", { name: "Add volunteer call" }).click();
  await p.getByLabel("Role title", { exact: true }).fill("Stage managers");
  await p
    .getByLabel("Role description")
    .fill("Help the stage team during Hackathon.");
  await p.getByLabel("Places", { exact: true }).fill("5");
  await p.getByRole("button", { name: "Post volunteer call" }).click();
  await expect(
    p.getByRole("link", { name: "View applicants" }).first(),
  ).toBeVisible();
}
test("club publishes, student registers and volunteers, club accepts", async ({
  browser,
  baseURL,
}, info) => {
  const local = info.project.name === "device-local";
  const ctx = () =>
    browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  const leadContext = await ctx(),
    studentContext = local ? leadContext : await ctx();
  const lead = await leadContext.newPage(),
    student = await studentContext.newPage();
  const path = (route: string) =>
    local ? "/demo" + (route === "/home" ? "/" : route) : route;
  async function select(p: Page, role: "student" | "lead") {
    if (local) {
      await p.goto("/demo/workspace");
      await p.getByLabel("Simulated role").selectOption(role);
      await p
        .getByRole("link", {
          name: role === "lead" ? "Open club dashboard" : "Open student app",
        })
        .click();
    } else {
      await p.goto("/signin");
      await p
        .getByRole("button", { name: role === "lead" ? /Isha/ : /Asha/ })
        .click();
    }
  }
  await select(lead, "lead");
  await publish(lead);
  await select(student, "student");
  const event = student
    .locator(".card")
    .filter({
      has: student.getByRole("heading", { name: "Hackathon", exact: true }),
    })
    .first();
  await expect(event).toContainText("Venue to be confirmed");
  await expect(
    student.locator(".feed > .card").first().locator(".social-event-title"),
  ).toHaveText("Hackathon");
  const role = student
    .locator(".real-volunteer-call")
    .filter({ hasText: "Hackathon" });
  await expect(role).toContainText("0 of 5 filled");
  const eventPath=await role.getByRole("link",{name:"Hackathon"}).getAttribute("href");
  expect(eventPath).toBeTruthy();
  await student.getByRole("button", { name: /Notifications/ }).click();
  for (const title of [
    "New event: Hackathon",
    "Volunteer call: Stage managers",
  ]) {
    const notification = student
      .locator(local ? "article.notification" : ".card")
      .filter({ has: student.getByText(title, { exact: true }) });
    await expect(notification).toHaveCount(1);
    await expect(notification.getByRole("link")).toHaveAttribute(
      "href",
      eventPath!,
    );
  }
  await student.getByRole("link",{name:local?"View event":"View details"}).first().click();
  await expect(student).toHaveURL(new URL(eventPath!,baseURL).href);
  await student.goto(path("/home"));
  await event.getByRole("button", { name: "Register", exact: true }).click();
  await student.getByRole("checkbox").check();
  await student.getByRole("button", { name: "Confirm registration" }).click();
  await student.getByRole("button", { name: "Close dialog" }).click();
  await role
    .getByRole("button", { name: "Apply to volunteer", exact: true })
    .click();
  await expect(role).toContainText("Withdraw application");
  if (local) await select(lead, "lead");
  await lead.goto(path("/club/events"));
  const post = lead
    .locator(".card")
    .filter({
      has: lead.getByRole("heading", { name: "Hackathon", exact: true }),
    });
  await post.getByRole("link", { name: "Manage event" }).click();
  await expect(lead.getByText("1 registered", { exact: true })).toBeVisible();
  await expect(lead.locator(".registration-list")).toContainText("Asha");
  await lead.goto(path("/club/overview"));
  await lead.getByRole("link", { name: /1 volunteer applicants/ }).click();
  await lead
    .locator(".card")
    .filter({ hasText: "Hackathon" })
    .getByRole("link", { name: "View applicants" })
    .click();
  await expect(lead.getByRole("heading", { name: "Asha" })).toBeVisible();
  await lead.getByRole("button", { name: "Accept", exact: true }).click();
  await lead
    .getByLabel("Reason", { exact: true })
    .fill("Available for the shift");
  await lead.getByRole("button", { name: "Accept volunteer" }).click();
  await expect(lead.getByText("1 of 5 filled", { exact: true })).toBeVisible();
  if (local) await select(student, "student");
  await student.goto(path("/volunteer"));
  await expect(
    student.getByRole("heading", { name: "Next shift" }),
  ).toBeVisible();
  await expect(student.locator(".real-volunteer-call")).toContainText(
    "Hackathon",
  );
  await student.goto(path("/home"));
  await student.getByRole("button", { name: /Notifications/ }).click();
  await expect(
    student.getByText("Volunteer application accepted", { exact: true }),
  ).toHaveCount(1);
  await leadContext.close();
  if (!local) await studentContext.close();
});
