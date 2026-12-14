import { test, expect, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
const out = path.resolve(
  process.env.CAMPUS_EVIDENCE_DIR ?? "../club-redesign/after",
  "controls",
);
const cases = {
  lead: [
    "club/overview",
    "club/events",
    "club/bookings",
    "club/volunteers?tab=roles",
    "club/volunteers?tab=applicants",
    "club/volunteers?tab=attendance",
    "club/volunteers/attendance/stage/live",
    "club/volunteers/attendance/stage/door",
    "club/volunteers/attendance/crew/review",
    "club/volunteers/attendance/ushers/setup",
    "club/volunteers/attendance/stage/off-site/new",
  ],
  faculty: ["workflow/queue", "workflow/attendance", "workflow/calendar", "workflow/book", "workflow/mentees", "workflow/mentees/meera", "workflow/queue/history", "workflow/profile"],
  hod: ["workflow/queue", "workflow/attendance", "workflow/calendar", "workflow/book", "workflow/queue/history", "workflow/profile"],
  student: ["", "book", "volunteer", "book/main-auditorium/slot"],
};
const selector = "button:visible,a[href]:visible,summary:visible";
async function snapshot(page: Page) {
  return page.evaluate(() =>
    JSON.stringify([
      location.href,
      [...document.querySelectorAll("input,textarea,select")]
        .filter((n) => n.getBoundingClientRect().width > 0)
        .map((n) => n.outerHTML),
      document.querySelector("main")?.innerText ?? document.body.innerText,
      document.querySelector<HTMLElement>("dialog[open]")?.innerText,
      [
        ...document.querySelectorAll(
          "[aria-pressed=true],.selected,details[open]",
        ),
      ].map((el) => el.textContent),
      document.querySelector("input:invalid:focus,textarea:invalid:focus")
        ?.outerHTML,
    ]),
  );
}
for (const [role, routes] of Object.entries(cases))
  test("control inventory " + role, async ({ page }) => {
    test.setTimeout(300000);
    await mkdir(out, { recursive: true });
    await page.clock.setFixedTime(new Date("2026-11-12T10:30:00+05:30"));
    await page.goto("/demo/workspace");
    await page.getByLabel("Simulated role").selectOption(role);
    const rows: string[] = [];
    for (const route of routes) {
      const url = "/demo/" + route;
      async function open() {
        await page.goto(url);
        await page.evaluate(() => document.fonts.ready);
        await page.locator("h1").first().waitFor();
        if (route === "club/bookings")
          await page.getByText("View chain and history →").first().waitFor();
      }
      await open();
      const list = page.locator(selector);
      const specs = await list.evaluateAll((els) =>
        els.map((el, index) => ({
          index,
          label:
            el.getAttribute("aria-label") ||
            el.textContent?.trim() ||
            el.getAttribute("title") ||
            el.tagName,
          html: el.outerHTML,
        })),
      );
      for (const spec of specs) {
        await open();
        if (route.endsWith("/slot") && spec.label === "Today")
          await page.getByRole("button", { name: "Next week" }).click();
        const el = page.locator(selector).nth(spec.index);
        if ((await el.count()) === 0) {
          rows.push(
            [route, spec.label, "state changed during enumeration"].join(" | "),
          );
          continue;
        }
        const disabled = await el.isDisabled(),
          active = await el.evaluate(
            (n) =>
              n.matches(
                ".active,.selected,[aria-current=page],[aria-pressed=true]",
              ) ||
              n.getAttribute("href") === location.pathname + location.search,
          );
        let outcome = "";
        if (disabled) outcome = "Disabled in fixture";
        else if (active) outcome = "Already selected";
        else {
          const before = await snapshot(page);
          await el.click({ timeout: 3500 }).catch(() => {
            outcome = "Could not activate";
          });
          if (!outcome) {
            try {
              await expect
                .poll(() => snapshot(page), { timeout: 550 })
                .not.toBe(before);
              outcome = "Changed route, content, form validation or selection";
            } catch {
              outcome = "No observable change";
            }
          }
        }
        rows.push(
          [
            route,
            spec.label.replaceAll("|", "/").replaceAll("\n", " "),
            outcome,
          ].join(" | "),
        );
      }
    }
    await writeFile(
      path.join(out, role + ".md"),
      "Route | Control | Observed result\n---|---|---\n" +
        rows.join("\n") +
        "\n",
    );
    expect(
      rows.filter(
        (r) =>
          r.endsWith("No observable change") ||
          r.endsWith("Could not activate") || r.endsWith("state changed during enumeration"),
      ),
    ).toEqual([]);
  });
