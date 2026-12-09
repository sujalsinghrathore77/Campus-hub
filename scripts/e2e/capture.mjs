import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
const root = path.resolve(process.argv[2] ?? "dist"),
  out = path.resolve(process.argv[3] ?? "../m5-account-admin/png-baseline");
const mime = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".jpeg": "image/jpeg",
};
const server = createServer(async (req, res) => {
  try {
    let u = new URL(req.url, "http://localhost");
    let file = u.pathname.startsWith("/demo")
      ? "index.html"
      : u.pathname.slice(1);
    res
      .writeHead(200, {
        "Content-Type": mime[path.extname(file)] ?? "application/octet-stream",
        "Cache-Control": "no-store",
      })
      .end(await readFile(path.join(root, file)));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch();
await mkdir(out, { recursive: true });
let results = [];
try {
  for (const width of [358, 390])
    for (const [name, route, heading] of [
      ["home", "/demo/", "What's on"],
      ["book", "/demo/book", "Venues and facilities"],
      ["slot", "/demo/book/main-auditorium/slot", "Main Auditorium"],
      ["volunteer", "/demo/volunteer", "Volunteering"],
    ]) {
      const context = await browser.newContext({
        viewport: { width, height: 844 },
        deviceScaleFactor: 1,
        timezoneId: "Asia/Kolkata",
        locale: "en-US",
        colorScheme: "light",
      });
      const page = await context.newPage();
      await page.clock.setFixedTime(new Date(1794718800000));
      await page.goto(origin + route);
      await page.getByRole("heading", { name: heading, exact: true }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      if (name === "slot")
        await page
          .getByRole("button", { name: "Mon, 30 Nov, 2026, Free", exact: true })
          .click();
      await page.screenshot({
        path: path.join(out, `${name}-${width}.png`),
        type: "png",
      });
      if (name === "home" && width === 358)
        await page.screenshot({
          path: path.join(out, "home-358-repeat.png"),
          type: "png",
        });
      const geometry = await page.evaluate(() => ({
        viewport: [innerWidth, innerHeight],
        dpr: devicePixelRatio,
        fontStatus: document.fonts.status,
        nodes: [...document.querySelectorAll("body *")].map((e) => ({
          tag: e.tagName,
          rect: JSON.stringify(e.getBoundingClientRect()),
          scroll: [e.scrollLeft, e.scrollTop],
          font: getComputedStyle(e).font,
        })),
      }));
      const bytes = await readFile(path.join(out, `${name}-${width}.png`));
      if (bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a")
        throw Error("Not PNG");
      results.push({
        name,
        width,
        sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
        geometry,
      });
      await context.close();
    }
  await writeFile(
    path.join(out, "metrics.json"),
    JSON.stringify(results, null, 2),
  );
  console.log(
    JSON.stringify({
      root,
      out,
      browser: browser.version(),
      captures: results.length,
      format: "verified native PNG",
      clock: 1794718800000,
    }),
  );
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
