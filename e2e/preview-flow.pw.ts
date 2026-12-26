import { test, expect, devices, type Page } from "@playwright/test";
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

for (const width of [358,390,1280]) test(`real publishing and session recovery at ${width}px`,async({browser,baseURL},info)=>{
  test.skip(info.project.name==="device-local" || (info.project.name==="audit-webkit" && width!==390));
  test.setTimeout(60_000);
  const mobile=info.project.name==="audit-webkit" ? devices["iPhone 13"] : width===390 ? devices["Pixel 7"] : undefined;
  const options={...mobile,baseURL,viewport:{width,height:844}};
  const leadContext=await browser.newContext(options), studentContext=await browser.newContext(options);
  const lead=await leadContext.newPage(), student=await studentContext.newPage();
  lead.setDefaultTimeout(8000);student.setDefaultTimeout(8000);
  const suffix=width+" "+info.project.name;
  const title="College announcement "+suffix, eventTitle="Student event "+suffix;
  const chooser=async (choice: string)=>{
    await lead.getByRole("button",{name:"+ New post",exact:true}).click();
    await lead.getByRole("button",{name:new RegExp("^"+choice)}).click();
  };
  const next=async()=>{
    await lead.getByRole("button",{name:/Next: poster/}).click();
    await expect(lead.getByRole("button",{name:/Next: publish confirmation/})).toBeVisible();
  };
  const post=async()=>{
    await lead.getByRole("button",{name:/Next: publish confirmation/}).click();
    const publishButton=lead.getByRole("button",{name:"Publish to college feed"});
    await expect(publishButton).toBeEnabled();
    await publishButton.evaluate((button:HTMLButtonElement)=>{button.click();button.click();});
    await expect(lead.getByRole("heading",{name:"Posted. Students can now see it."})).toBeVisible();
  };
  try {
    await lead.goto("/__preview/workspace");
    await lead.getByRole("button",{name:/Club lead Isha/}).click();
    await expect(lead.getByRole("button",{name:"Book a venue",exact:true})).toBeVisible();
    await expect(lead.getByRole("button",{name:"Event with registration",exact:true}).first()).toBeVisible();
    let documents=0;
    lead.on("request",request=>{if(request.resourceType()==="document") documents++;});
    await lead.getByRole("button",{name:"Announcement",exact:true}).click();
    await lead.getByLabel("Title",{exact:true}).fill(title);
    await lead.getByLabel("Description",{exact:true}).fill("Our college club meeting and announcements.");
    await expect(lead.getByRole("combobox",{name:"Audience",exact:true})).toHaveValue("college");
    await expect(lead.getByLabel("Registration closes")).toHaveCount(0);
    await lead.route("**/api/session?*",route=>route.fulfill({status:502,contentType:"text/html",body:"<h1>Temporary gateway error</h1>"}),{times:1});
    const recovery=lead.waitForResponse(response=>response.url().includes("/api/session") && response.status()===502);
    await lead.evaluate(()=>window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true})));
    await recovery;
    await expect(lead.getByLabel("Description",{exact:true})).toHaveValue("Our college club meeting and announcements.");
    await expect(lead.getByText("Showing the last loaded data. Unsaved input is kept.")).toBeVisible();
    await lead.getByRole("button",{name:"Refresh",exact:true}).click();
    await expect(lead.getByText("Showing the last loaded data. Unsaved input is kept.")).toHaveCount(0);
    expect(documents).toBe(0);
    await lead.getByRole("button",{name:"Save draft",exact:true}).first().click();
    await expect(lead.getByText("Draft saved to your account.")).toBeVisible();
    await lead.reload();
    await expect(lead.getByLabel("Title",{exact:true})).toHaveValue(title);
    await next();
    if (width===390) {
      const {encode}=await import("fast-png");
      const png=Buffer.from(encode({width:2400,height:1800,data:new Uint8Array(2400*1800*4).fill(255)}));
      await lead.route("**/api/assets",async route=>{
        if(info.project.name!=="audit-webkit"){
          const response=await route.fetch({timeout:8000});
          expect(response.status()).toBe(200);
        }
        await route.abort();
      },{times:1});
      await lead.getByLabel("Poster alt text").fill("Wide club illustration");
      await lead.locator('input[type=file]').setInputFiles({name:"club.png",mimeType:"image/png",buffer:png});
      await lead.getByRole("button",{name:"Retry poster upload"}).click();
      const uploaded=lead.getByRole("img",{name:"Wide club illustration"}).first();
      await expect(uploaded).toBeVisible();
      const dimensions=await uploaded.evaluate((image:HTMLImageElement)=>[image.naturalWidth,image.naturalHeight]);
      expect(dimensions[0]*dimensions[1]).toBeLessThanOrEqual(4_000_000);
      expect(dimensions[0]/dimensions[1]).toBeCloseTo(4/3,2);
      await lead.reload();
      await expect(lead.getByRole("img",{name:"Wide club illustration"}).first()).toBeVisible();
    }
    await post();
    await lead.getByRole("button",{name:"Close dialog"}).click();
    await lead.getByRole("navigation",{name:"Club navigation"}).getByText("Events",{exact:true}).click();
    await chooser("Event with registration");
    await lead.getByLabel("Event title").fill(eventTitle);
    await lead.getByLabel("Short caption").fill("Join this event.");
    await lead.getByLabel("Full description").fill("College students can register for a test event.");
    await lead.getByLabel("Event date").fill(day);
    await lead.getByLabel("Start time").fill("14:00");
    await lead.getByLabel("End time (optional)").fill("18:00");
    await lead.getByRole("button",{name:/Next: poster/}).click();
    await expect(lead.getByLabel("Entry rules",{exact:true})).toBeFocused();
    await expect(lead.getByLabel("Contact or organiser help")).toHaveAttribute("aria-invalid","true");
    await lead.getByRole("button",{name:"Use selected eligibility rule"}).click();
    await lead.getByRole("button",{name:"No additional entry rules",exact:true}).last().click();
    await lead.getByLabel("Contact or organiser help").fill("Message the club in Campus Hub.");
    await next();
    await post();
    await lead.getByRole("button",{name:"Close dialog"}).click();
    await lead.getByRole("navigation",{name:"Club navigation"}).getByText("Events",{exact:true}).click();
    await chooser("Volunteer call");
    await lead.getByRole("combobox",{name:"Linked event",exact:true}).selectOption({label:eventTitle});
    await lead.getByLabel("Role title",{exact:true}).fill("Event helpers "+suffix);
    await lead.getByLabel("Role description").fill("Welcome students and help with event setup.");
    await lead.getByRole("button",{name:"Post volunteer call"}).click();
    await expect(lead.getByRole("link",{name:"View applicants"}).first()).toBeVisible();
    await student.goto("/__preview/workspace");
    await student.getByRole("button",{name:/Student Asha/}).click();
    const announcement=student.locator(".social-event-card").filter({hasText:title});
    await expect(announcement).toContainText("Our college club meeting and announcements.");
    await expect(announcement.getByRole("button",{name:/register/i})).toHaveCount(0);
    if(width===390) await expect(announcement.getByRole("img",{name:"Wide club illustration"})).toBeVisible();
    const event=student.locator(".event-card").filter({hasText:eventTitle});
    await event.getByRole("button",{name:"Register",exact:true}).click();
    await student.getByRole("checkbox").check();
    await student.getByRole("button",{name:"Confirm registration"}).click();
    await expect(student.getByRole("heading",{name:"You’re registered"})).toBeVisible();
    await student.getByRole("button",{name:"Close dialog"}).click();
    const role=student.locator(".recruit-card").filter({hasText:"Event helpers "+suffix});
    await role.getByRole("button",{name:"Apply to volunteer"}).click();
    await expect(role.getByRole("button",{name:"Withdraw application"})).toBeVisible();
    await lead.reload();
    await lead.locator(".card").filter({hasText:"Event helpers "+suffix}).getByRole("link",{name:"View applicants"}).click();
    await expect(lead.getByRole("heading",{name:"Asha"})).toBeVisible();
    if(width===358) {
      await lead.getByRole("button",{name:"Accept",exact:true}).click();
      await lead.getByLabel("Reason",{exact:true}).fill("Available for this shift.");
      await lead.getByRole("button",{name:"Accept volunteer",exact:true}).click();
      await expect(lead.getByText("accepted",{exact:true})).toBeVisible();
      await student.reload();
      await expect(role.getByText("Accepted",{exact:true})).toBeVisible();
      await student.getByRole("button",{name:/Notifications/}).click();
      await expect(student.getByText("Volunteer application accepted",{exact:true})).toBeVisible();
      await student.goto("/home");
    }
    await lead.getByRole("navigation",{name:"Club navigation"}).getByText("Events",{exact:true}).click();
    await lead.getByRole("button",{name:"Actions for "+eventTitle}).click();
    await lead.getByRole("link",{name:"Manage event",exact:true}).click();
    await expect(lead.locator(".registration-list")).toContainText("Asha");
    await student.reload();
    await expect(event.getByRole("button",{name:"Registered",exact:true})).toBeVisible();
    await student.getByRole("navigation").getByText("Profile",{exact:true}).click();
    await student.getByRole("link",{name:"View full record",exact:true}).click();
    await student.getByRole("button",{name:"Registered",exact:true}).click();
    await expect(student.getByText(eventTitle,{exact:true})).toBeVisible();
    await lead.getByRole("link",{name:"Edit post",exact:true}).click();
    await expect(lead.getByRole("heading",{name:"Edit event with registration"})).toBeVisible();
    await lead.getByRole("navigation",{name:"Club navigation"}).getByText("Events",{exact:true}).click();
    await lead.getByRole("button",{name:"Actions for "+title}).click();
    await lead.getByRole("link",{name:"Edit post",exact:true}).click();
    await lead.getByLabel("Description",{exact:true}).fill("Updated news for club members.");
    await lead.getByRole("button",{name:"Save changes",exact:true}).first().click();
    await expect(lead.getByText("Published changes saved.")).toBeVisible();
    await student.goto("/home");
    await expect(announcement).toContainText("Updated news for club members.");
    await lead.getByRole("navigation",{name:"Club navigation"}).getByText("Events",{exact:true}).click();
    await lead.getByRole("button",{name:"Actions for "+title}).click();
    await lead.getByRole("button",{name:"Withdraw announcement",exact:true}).click();
    await lead.getByLabel("Cancellation reason").fill("Announcement superseded.");
    await lead.getByRole("button",{name:"Confirm withdrawal",exact:true}).click();
    await expect(lead.getByRole("button",{name:"Confirm withdrawal",exact:true})).toHaveCount(0);
    await student.reload();
    await expect(announcement).toHaveCount(0);

    for (const page of [lead,student])
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await lead.route("**/api/session?*",route=>route.fulfill({
      status:401,contentType:"application/json",body:JSON.stringify({error:{code:"AUTH_REQUIRED",message:"Sign in to continue."}}),
    }));
    await lead.evaluate(()=>window.dispatchEvent(new Event("focus")));
    await expect(lead).toHaveURL(/\/__preview\/workspace\?return_to=/);
  } finally {
    await leadContext.close();
    await studentContext.close();
  }
});

for (const width of [390,1280]) test(`add registration to the same published post at ${width}px`,async({browser,baseURL},info)=>{
  test.skip(info.project.name === "device-local" || (info.project.name === "audit-webkit" && width !== 390));
  test.setTimeout(60_000);
  const device = width === 1280 ? {} : info.project.name === "audit-webkit" ? devices["iPhone 13"] : devices["Pixel 7"];
  const options = {...device,baseURL,viewport:{width,height:844}};
  const leadContext = await browser.newContext(options), studentContext = await browser.newContext(options);
  const lead = await leadContext.newPage(), student = await studentContext.newPage();
  const title = "Same post registration " + width + " " + info.project.name;
  const content = "The original announcement and its poster remain on the shared link.";
  try {
    await lead.goto("/__preview/workspace");
    await lead.getByRole("button",{name:/Club lead Isha/}).click();
    await lead.getByRole("button",{name:"Announcement",exact:true}).click();
    await lead.getByLabel("Title",{exact:true}).fill(title);
    await lead.getByLabel("Description",{exact:true}).fill(content);
    await lead.getByRole("button",{name:/Next: poster/}).click();

    const {encode} = await import("fast-png");
    const image = Buffer.from(encode({width:20,height:10,data:new Uint8Array(20*10*4).fill(220)}));
    await lead.getByLabel("Poster alt text").fill("Original club poster");
    await lead.locator('input[type=file]').setInputFiles({name:"club.png",mimeType:"image/png",buffer:image});
    await expect(lead.getByRole("img",{name:"Original club poster"}).first()).toBeVisible();
    await lead.getByRole("button",{name:/Next: publish confirmation/}).click();
    await lead.getByRole("button",{name:"Publish to college feed"}).click();
    await expect(lead.getByRole("heading",{name:"Posted. Students can now see it."})).toBeVisible();

    const posterRequest = () => student.waitForResponse(response => /\/api\/assets\//.test(response.url()) && response.status() === 200);
    const initialPoster = posterRequest();
    await student.goto("/__preview/workspace");
    await student.getByRole("button",{name:/Student Asha/}).click();
    const card = student.locator(".social-event-card").filter({hasText:title});
    const href = await card.getByRole("link",{name:title}).getAttribute("href");
    expect(href).toMatch(/^\/events\//);
    await expect(card.getByRole("button",{name:/register/i})).toHaveCount(0);
    const poster = new URL((await initialPoster).url()).pathname;
    await expect(card.getByRole("img",{name:"Original club poster"})).toBeVisible();

    await lead.getByRole("button",{name:"Close dialog"}).click();
    await lead.getByRole("navigation",{name:"Club navigation"}).getByText("Events",{exact:true}).click();
    await lead.getByRole("button",{name:"Actions for "+title}).click();
    await lead.getByRole("link",{name:"Add registration",exact:true}).click();
    await lead.getByRole("button",{name:"Save registration settings"}).click();
    await expect(lead.getByLabel("Event date")).toHaveAttribute("aria-invalid","true");
    await lead.getByLabel("Event date").fill(day);
    await lead.getByLabel("Start time").fill("14:00");
    await lead.getByLabel("End time (optional)").fill("18:00");
    await lead.getByLabel("Capacity (optional)").fill("2");
    await lead.getByRole("button",{name:"Preview as student"}).click();
    await expect(lead.getByRole("img",{name:"Original club poster"})).toBeVisible();
    await lead.getByRole("button",{name:"Save registration settings"}).click();
    await expect(lead.getByText("Registration added to the original post.")).toBeVisible();
    await lead.reload();
    await expect(lead.getByRole("heading",{name:"Manage registration"})).toBeVisible();

    const refreshedPoster = posterRequest();
    await student.reload();
    await expect(card).toHaveCount(1);
    await expect(card.getByRole("link",{name:title})).toHaveAttribute("href",href!);
    expect(new URL((await refreshedPoster).url()).pathname).toBe(poster);
    await expect(card.getByRole("img",{name:"Original club poster"})).toBeVisible();
    await expect(card).toContainText(content);
    await student.goto(href!);
    await student.getByRole("button",{name:"Register now",exact:true}).click();
    await student.getByRole("checkbox").check();
    await student.getByRole("button",{name:"Confirm registration"}).click();
    await expect(student.getByRole("heading",{name:"You’re registered"})).toBeVisible();

    await lead.reload();
    await expect(lead.locator(".registration-list")).toContainText("Asha");
    await lead.getByLabel("Capacity (optional)").fill("3");
    await lead.getByRole("button",{name:"Save registration settings"}).click();
    await expect(lead.getByText("Registration settings saved.")).toBeVisible();
    await lead.getByRole("button",{name:"Pause registration",exact:true}).click();
    await expect(lead.getByText("Registration paused.",{exact:true})).toBeVisible();
    await lead.getByRole("button",{name:"Reopen registration",exact:true}).click();
    await expect(lead.getByText("Registration reopened.",{exact:true})).toBeVisible();
    await lead.getByRole("button",{name:"Close registration",exact:true}).click();
    await expect(lead.getByText("Registration closed.",{exact:true})).toBeVisible();
    await expect(lead.locator(".registration-list")).toContainText("Asha");
    for (const page of [lead,student])
      expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally {
    await leadContext.close();
    await studentContext.close();
  }
});
