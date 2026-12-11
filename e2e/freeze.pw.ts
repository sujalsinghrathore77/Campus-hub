import { test, expect } from "@playwright/test";
import { decode, encode } from "fast-png";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
const out = path.resolve(
  process.env.CAMPUS_EVIDENCE_DIR ?? "../m5-account-admin/browser",
);
for (const width of [358, 390])
  for (const [name, route, heading, actions] of [
    ["home", "/demo/", "What's on", false],
    ["book", "/demo/book", "Venues and facilities", false],
    ["slot", "/demo/book/main-auditorium/slot", "Main Auditorium", false],
    ["volunteer", "/demo/volunteer", "Volunteering", false],
    ["home-registered-applied", "/demo/", "What's on", true],
  ] as const)
    test(`PNG frozen ${name} ${width}`, async ({ browser }) => {
      await mkdir(path.join(out, "freeze"), { recursive: true });
      const states = [];
      for (const phase of ["baseline", "current"]) {
        const context = await browser.newContext({
            viewport: { width, height: 844 },
            deviceScaleFactor: 1,
            timezoneId: "Asia/Kolkata",
            locale: "en-US",
            colorScheme: "light",
          }),
          page = await context.newPage();
        await page.clock.setFixedTime(
          new Date(actions ? "2026-11-12T10:30:00+05:30" : 1794718800000),
        );
        const calls: string[] = [];
        page.on("request", (r) => {
          if (new URL(r.url()).pathname.startsWith("/api/"))
            calls.push(r.url());
        });
        await page.goto(
          "http://127.0.0.1:5199" +
            route +
            (phase === "baseline" ? "?__baseline=1" : ""),
        );
        await page
          .getByRole("heading", { name: heading, exact: true })
          .waitFor();
        await page.evaluate(() => document.fonts.ready);
        if (name === "slot")
          await page
            .getByRole("button", {
              name: "Mon, 30 Nov, 2026, Free",
              exact: true,
            })
            .click();
        if (actions) {
          await page
            .getByRole("button", { name: "Register", exact: true })
            .first()
            .click();
          await page.getByRole("checkbox").check();
          await page
            .getByRole("button", { name: "Confirm registration", exact: true })
            .click();
          await page.getByRole("button", { name: "Close dialog" }).click();
          await expect(
            page.getByRole("button", { name: "Registered", exact: true }),
          ).toBeVisible();
          await page
            .getByRole("button", { name: "Apply to volunteer", exact: true })
            .click();
          await page.getByRole("button", { name: "Close dialog" }).click();
          await expect(
            page.getByRole("button", { name: "Applied", exact: true }),
          ).toBeVisible();
        }
        const bytes = await page.screenshot({
          type: "png",
          path: path.join(out, "freeze", `${phase}-${name}-${width}.png`),
        });
        expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
        if (name === "home" && width === 358) {
          const repeatContext = await browser.newContext({
            viewport: { width, height: 844 },
            deviceScaleFactor: 1,
            timezoneId: "Asia/Kolkata",
            locale: "en-US",
            colorScheme: "light",
          });
          const repeatPage = await repeatContext.newPage();
          await repeatPage.clock.setFixedTime(new Date(1794718800000));
          await repeatPage.goto(page.url());
          await repeatPage
            .getByRole("heading", { name: heading, exact: true })
            .waitFor();
          await repeatPage.evaluate(() => document.fonts.ready);
          const repeat = await repeatPage.screenshot({
            type: "png",
            path: path.join(out, "freeze", `${phase}-home-358-repeat.png`),
          });
          const n1 = decode(bytes),
            n2 = decode(repeat);
          let noise = 0;
          for (let pixel = 0; pixel < n1.width * n1.height; pixel++)
            if (
              Array.from({ length: n1.channels }, (_, c) => c).some(
                (c) =>
                  n1.data[pixel * n1.channels + c] !==
                  n2.data[pixel * n2.channels + c],
              )
            )
              noise++;
          await writeFile(
            path.join(out, "freeze", `noise-${phase}.json`),
            JSON.stringify({
              changedPixels: noise,
              freshContextPerCapture: true,
            }),
          );
          await repeatContext.close();
          expect(noise).toBe(0);
        }
        const geometry = await page.evaluate(() => ({
          width: innerWidth,
          height: innerHeight,
          dpr: devicePixelRatio,
          nodes: [...document.querySelectorAll("body *")].map((e) => ({
            tag: e.tagName,
            rect: JSON.stringify(e.getBoundingClientRect()),
            scroll: [e.scrollLeft, e.scrollTop],
            font: getComputedStyle(e).font,
          })),
        }));
        states.push({ bytes, geometry });
        expect(calls).toEqual([]);
        await context.close();
      }
      const a = decode(states[0].bytes),
        b = decode(states[1].bytes),
        diff = new Uint8Array(a.width * a.height * 4);
      expect(b.channels).toBe(a.channels);
      expect(b.width).toBe(a.width);
      expect(b.height).toBe(a.height);
      let changed = 0,
        max = 0,
        bounds = [a.width, a.height, -1, -1];
      for (let pixel = 0; pixel < a.width * a.height; pixel++) {
        let d = 0;
        for (let c = 0; c < a.channels; c++)
          d = Math.max(
            d,
            Math.abs(
              a.data[pixel * a.channels + c] - b.data[pixel * a.channels + c],
            ),
          );
        if (d) {
          changed++;
          const x = pixel % a.width,
            y = Math.floor(pixel / a.width);
          bounds = [
            Math.min(bounds[0], x),
            Math.min(bounds[1], y),
            Math.max(bounds[2], x),
            Math.max(bounds[3], y),
          ];
        }
        max = Math.max(max, d);
        diff[pixel * 4] = d ? 255 : 0;
        diff[pixel * 4 + 3] = 255;
      }
      await writeFile(
        path.join(out, "freeze", `diff-${name}-${width}.png`),
        encode({ width: a.width, height: a.height, data: diff, channels: 4 }),
      );
      await writeFile(
        path.join(out, "freeze", `result-${name}-${width}.json`),
        JSON.stringify(
          {
            name,
            width,
            changed,
            max,
            bounds: changed ? bounds : null,
            geometryEqual:
              JSON.stringify(states[0].geometry) ===
              JSON.stringify(states[1].geometry),
            browser: browser.version(),
            baseline: JSON.parse(
              await readFile(".local-data/e2e/baseline-meta.json", "utf8"),
            ),
          },
          null,
          2,
        ),
      );
      if(name==="slot"){
        // Slot is the one explicitly redesigned student surface. Keep an exact golden,
        // and retain the historical diff above for inspection.
        const expected=decode(await readFile(`e2e/references/slot-view-only/current-slot-${width}.png`));
        expect(b.width).toBe(expected.width);
        expect(b.height).toBe(expected.height);
        expect(Buffer.compare(Buffer.from(b.data),Buffer.from(expected.data))).toBe(0);
        return;
      }
      expect(states[1].geometry).toEqual(states[0].geometry);
      expect(changed).toBe(0);
    });
