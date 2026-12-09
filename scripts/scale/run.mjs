import { build } from "esbuild";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
await fs.mkdir(".local-data", { recursive: true });
await build({
  entryPoints: ["server/scale/cli.ts"],
  outfile: ".local-data/scale-cli.mjs",
  platform: "node",
  format: "esm",
  packages: "external",
  bundle: true,
  define: { "import.meta.env": '{"DEV":false,"MODE":"test"}' },
});
const p = spawn(
  process.execPath,
  [".local-data/scale-cli.mjs", ...process.argv.slice(2)],
  { stdio: "inherit", env: process.env },
);
p.on("exit", (code) => (process.exitCode = code ?? 1));
