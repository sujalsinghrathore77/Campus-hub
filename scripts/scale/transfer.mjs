import { build } from "esbuild";
import { spawn } from "node:child_process";
await build({
  entryPoints: ["server/scale/transfer-cli.ts"],
  outfile: ".local-data/transfer-cli.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
});
const c = spawn(
  process.execPath,
  [".local-data/transfer-cli.mjs", ...process.argv.slice(2)],
  { stdio: "inherit" },
);
c.on("exit", (code) => process.exit(code ?? 1));
