import { readFile } from "node:fs/promises";
import { preview } from "vite";
const manifest = JSON.parse(
  await readFile("dist-demo/manifest.webmanifest", "utf8"),
);
const server = await preview({
  configFile: false,
  base: manifest.scope,
  build: { outDir: "dist-demo" },
  preview: {
    host: "127.0.0.1",
    port: Number(process.env.CAMPUS_DEMO_PORT || 5183),
    strictPort: true,
  },
});
server.printUrls();
