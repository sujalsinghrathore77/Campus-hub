import { build } from "esbuild";
import { spawn } from "node:child_process";
if(process.env.CAMPUS_PREVIEW_IDENTITIES==="1"){await import("./preview.mjs")}else{
await build({
  entryPoints: ["server/dev/server.ts"],
  outfile: ".local-data/dev-server.mjs",
  define: { "import.meta.env": '{"DEV":false,"MODE":"production"}' },
  bundle: true,
  platform: "node",
  target: "node26",
  format: "esm",
  packages: "external",
});
const child = spawn(process.execPath, [".local-data/dev-server.mjs"], {
  stdio: "inherit",
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 0));

}
