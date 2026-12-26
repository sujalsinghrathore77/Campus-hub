import { build } from "esbuild";
import { readdir, readFile, writeFile, mkdir, cp, rm } from "node:fs/promises";
import path from "node:path";
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};
const assets = {};
async function walk(dir) {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, item.name);
    if (item.isDirectory()) await walk(file);
    else {
      const name = "/" + path.relative("dist", file).split(path.sep).join("/");
      assets[name] = {
        body: (await readFile(file)).toString("base64"),
        mime: types[path.extname(file)] || "application/octet-stream",
      };
    }
  }
}
await cp("dist-admin","dist",{recursive:true});
await walk("dist");
const generated = "server/generated-assets.ts";
await writeFile(
  generated,
  `export const assets:Record<string,{body:string;mime:string}>=${JSON.stringify(assets)};\n`,
);
try {
  await build({
    entryPoints: {index: "server/worker.ts", production: "server/production.ts"},
    outdir: "dist/server",
    define: { "import.meta.env": '{"DEV":false,"MODE":"production"}' },
    bundle: true,
    platform: "browser",
    target: "es2022",
    format: "esm",
    minify: true,
    metafile: true,
  }).then(async (r) => {
    if (
      Object.keys(r.metafile.inputs).some(
        (p) => p.includes("server/dev/") || p.includes("server/testing/") || p.includes("server/data/postgres/") || p.includes("node_modules/pg/"),
      )
    )
      throw new Error("Development-only code reached the Worker bundle.");
  });
} finally {
  await rm(generated, { force: true });
}
await mkdir("dist/.openai", { recursive: true });
await cp(".openai/hosting.json", "dist/.openai/hosting.json");
await cp("drizzle", "dist/.openai/drizzle", { recursive: true });
console.log("Built Worker, embedded UI assets and versioned D1 migrations.");
