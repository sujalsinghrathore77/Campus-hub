import "./prepare-baseline.mjs";
import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import { spawn } from "node:child_process";
await mkdir(".local-data/e2e", { recursive: true });
await build({
  entryPoints: ["server/e2e/server.ts"],
  outfile: ".local-data/e2e/server.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  define: { "import.meta.env": '{"DEV":false}' },
});
const child = spawn(process.execPath, [".local-data/e2e/server.mjs"], {
  stdio: "inherit",
});
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code) => process.exit(code ?? 1));
