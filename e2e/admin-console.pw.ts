import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test("search and persist a faculty coordinator assignment", async ({ page }) => {
  await page.goto("/__preview/workspace");
  await page.getByRole("button", {name:/Super admin Dr. Sen/}).click();
  await page.getByRole("link", {name:"Clubs",exact:true}).click();
  const club=page.getByRole("button",{name:"Coding Club",exact:true});
  await club.click();
  const panel=page.getByLabel("Club management");
  await panel.getByRole("button",{name:"Change faculty coordinator"}).click();
  const search=panel.getByRole("searchbox",{name:"Search faculty by name or email"});
  await search.fill("no matching coordinator");
  await expect(panel.getByText("No active faculty coordinators match this search.")).toBeVisible();
  await expect(panel.getByRole("button",{name:"Save change"})).toBeDisabled();
  await search.fill("Mehta");
  const select=panel.getByRole("combobox",{name:"Faculty coordinator",exact:true});
  await expect(select.locator("option").last()).toHaveText(/Prof\. Mehta.*ISE.*Active/);
  await select.selectOption("faculty-alt");
  await panel.getByLabel("Reason",{exact:true}).fill("Verify coordinator persistence.");
  await panel.getByLabel("Confirm this change").check();
  await panel.getByRole("button",{name:"Save change"}).click();
  const row=page.getByRole("row").filter({has:club});
  await expect(row).toContainText("Prof. Mehta");
  await expect(panel.getByText("Prof. Mehta",{exact:true})).toBeVisible();
  await page.reload();
  await expect(row).toContainText("Prof. Mehta");
  await expect(panel.getByText("Prof. Mehta",{exact:true})).toBeVisible();
  await page.goto("/__preview/workspace");
  await page.getByRole("button",{name:/Faculty Prof. Mehta/}).click();
  await page.getByRole("link",{name:"Profile",exact:true}).click();
  await expect(page.getByText(/Coding Club/)).toBeVisible();
});

test("verify club, invite faculty and lead, suspend student", async ({
  page,
}, info) => {
  test.setTimeout(30000);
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
  await page.getByRole("button",{name:"Pending",exact:true}).click();
  await club.click();
  await page.getByRole("button", { name: "Verify club" }).click();
  await save();
  await page.getByRole("button",{name:"All",exact:true}).click();
  await expect(page.getByRole("row").filter({ has: club })).toContainText(
    "verified",
  );
  await club.click();
  await page.getByRole("button", { name: "Invite club lead" }).click();
  const invited = info.project.name + ".club.lead@gmail.com";
  await page.getByLabel("College email or Gmail").fill(invited);
  await audit();
  await save();
  const panel = page.locator("#club-management");
  await expect(panel.getByText(invited,{exact:false})).toBeVisible();
  await expect(panel.getByText("pending",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Verified",exact:true}).click();
  await expect(club).toHaveAttribute("aria-pressed","true");
  const another=page.getByRole("button",{name:"IEEE Student Branch",exact:true});
  await another.focus();
  await page.keyboard.press("Enter");
  await expect(panel.getByRole("heading",{name:"IEEE Student Branch",exact:true})).toBeVisible();
  await expect(another).toHaveAttribute("aria-pressed","true");
  await expect(panel.getByText(invited,{exact:false})).toHaveCount(0);
  await club.locator("..").locator("..").getByText("verified",{exact:true}).click();
  await expect(panel.getByRole("heading",{name,exact:true})).toBeVisible();
  await page.reload();
  await expect(club).toHaveAttribute("aria-pressed","true");
  await page.getByRole("textbox",{name:"Filter list"}).fill(name);
  await expect(panel.getByText(invited,{exact:false})).toBeVisible();
  await panel.getByRole("button",{name:"Revoke invite"}).click();
  await save();
  await expect(panel.getByText("revoked",{exact:true})).toBeVisible();
  await panel.getByRole("button",{name:"Suspend club"}).click();
  await save();
  await page.getByRole("button",{name:"Suspended",exact:true}).click();
  await expect(club).toHaveAttribute("aria-pressed","true");
  await expect(panel.getByRole("heading",{name,exact:true})).toBeVisible();
  if (info.project.name === "desktop") {
    const auth = await page.evaluate(()=>sessionStorage.getItem("campus-admin-session") || "");
    const origin = new URL(page.url()).origin;
    for (let i=0;i<21;i++) {
      const result = await page.request.post("/api/admin/console/actions",{
        headers:{origin,"X-CampusEvent-CSRF":"same-origin","X-Campus-Admin-Session":auth,"Idempotency-Key":crypto.randomUUID()},
        data:{action:"add-club",name:"Pagination Club "+i,confirm:true,reason:"Isolated pagination check"},
      });
      expect(result.ok()).toBeTruthy();
    }
    await page.getByRole("button",{name:"Pending",exact:true}).click();
    await page.getByRole("textbox",{name:"Filter list"}).fill("Pagination Club");
    const items=page.locator("tbody .pick");
    await expect(items).toHaveCount(20);
    await page.getByRole("button",{name:"Load more"}).click();
    await expect(items).toHaveCount(21);
    const last = items.last();
    const selected = await last.innerText();
    await last.click();
    await expect(panel.getByRole("heading",{name:selected,exact:true})).toBeVisible();
  }
  await page.getByRole("link", { name: "People", exact: true }).click();
  await page.getByRole("button", { name: "+ Invite a person" }).click();
  await page
    .getByLabel("Email address")
    .fill(info.project.name + "@preview.invalid");
  await page.getByRole("combobox",{name:"Department",exact:true}).selectOption("ISE");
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
