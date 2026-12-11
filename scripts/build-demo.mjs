import { resolve, sep } from "node:path";
import { build } from "vite";
import { readFile, writeFile, copyFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { buildInfo } from "./build-info.mjs";
const base = process.env.CAMPUS_DEMO_BASE || "/";
if (!/^\/(?:[\w-]+\/)*$/.test(base))
  throw Error("Use a base such as / or /Campus-hub/.");
const out = "dist-demo",
  info = { ...buildInfo(), base };
await build({
  base,
  define: { __CAMPUS_STATIC_BUILD__: JSON.stringify(info) },
  build: { outDir: out, emptyOutDir: true },
  plugins: [
    {
      name: "static-campus-demo",
      transformIndexHtml() {
        return [
          {
            tag: "link",
            attrs: { rel: "manifest", href: base + "manifest.webmanifest" },
          },
          { tag: "script", attrs: { src: base + "install.js", defer: true } },
        ];
      },
      generateBundle(_, bundle) {
        for (const output of Object.values(bundle))
          if (
            output.type === "chunk" &&
            Object.keys(output.modules).some((id) =>
              id.startsWith(resolve("server") + sep),
            )
          )
            throw Error("Server module in static output: " + output.fileName);
      },
    },
  ],
});
for (const size of [192, 512])
  await copyFile(
    "static-demo/icon-" + size + ".png",
    out + "/icon-" + size + ".png",
  );
await writeFile(
  out + "/manifest.webmanifest",
  JSON.stringify({
    name: "CampusEvent Demo",
    short_name: "CampusEvent",
    id: base,
    start_url: base,
    scope: base,
    display: "standalone",
    theme_color: "#101216",
    background_color: "#f4f3ef",
    icons: [192, 512].map((size) => ({
      src: "icon-" + size + ".png",
      sizes: size + "x" + size,
      type: "image/png",
    })),
  }),
);
await writeFile(
  out + "/install.js",
  `if("serviceWorker" in navigator)navigator.serviceWorker.register(${JSON.stringify(base + "sw.js")}).catch(error=>console.error("Offline setup failed",error));`,
);
await copyFile(out + "/index.html", out + "/404.html");
await writeFile(out + "/_redirects", base + "* " + base + "index.html 200\n");
await writeFile(out + "/.nojekyll", "");
const files = (await readdir(out, { recursive: true, withFileTypes: true }))
  .filter((x) => x.isFile())
  .map((x) => [x.parentPath, x.name].join("/").split("dist-demo/").at(-1))
  .filter((x) => !["_redirects", ".nojekyll", "404.html"].includes(x))
  .sort();
const version = createHash("sha256");
for (const file of files) version.update(await readFile(out + "/" + file));
const worker = (await readFile("static-demo/sw-template.js", "utf8"))
  .replace("BUILD_VERSION", JSON.stringify(version.digest("hex")))
  .replace("BUILD_FILES", JSON.stringify(files));
await writeFile(out + "/sw.js", worker);
