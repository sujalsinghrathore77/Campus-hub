import { build } from "esbuild";
import { spawn } from "node:child_process";
await build({
  entryPoints: ["server/scale/jobs.ts"],
  outfile: ".local-data/jobs.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
});
const c = spawn(process.execPath, [".local-data/jobs.mjs"], {
  stdio: "inherit",
});
c.on("exit", (code) => process.exit(code ?? 1));
