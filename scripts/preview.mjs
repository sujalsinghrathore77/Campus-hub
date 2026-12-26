import {buildInfo} from "./build-info.mjs";
import { build } from "esbuild";
import { spawn } from "node:child_process";
if (
  process.env.NODE_ENV === "production" ||
  process.env.DATABASE_URL ||
  process.env.CAMPUS_TEST_POSTGRES_URL
)
  throw Error("Refusing production or external database configuration");
const port = Number(process.env.CAMPUS_PREVIEW_PORT || 5182);
if (process.argv.includes("--reset")) {
  if(!process.argv.includes("--yes")){
    if(!process.stdin.isTTY)throw Error("Confirmation required. Run interactively or pass --yes to confirm reset.");
    const {createInterface}=await import("node:readline/promises");
    const prompt=createInterface({input:process.stdin,output:process.stdout});
    try{if((await prompt.question("Reset Preview College and end all preview sessions? Type RESET: ")).trim()!=="RESET")process.exitCode=1;}finally{prompt.close()}
    if(process.exitCode)process.exit(process.exitCode);
  }
  const origin = "http://127.0.0.1:" + port;
  const result = await fetch(origin + "/__preview/reset", {
    method: "POST",
    headers: { origin },
    body: new URLSearchParams({ confirm: "reset-preview" }),
    redirect: "manual",
  });
  if (result.status !== 303)
    throw Error("Preview reset failed: " + result.status);
  console.log("Preview College reset.");
  process.exit(0);
}
console.log(
  "Anyone on this network can act as any fixture user. Use a private hotspot.",
);
const info=buildInfo();
const launchEnv = { CAMPUS_BUILD_DATE:info.date,CAMPUS_BUILD_COMMIT:info.commit, ...process.env, CAMPUS_PREVIEW_IDENTITIES: "1" };
const { build: ui } = await import("vite");
await ui({
  build: { outDir: ".local-data/preview-"+port+"/ui", emptyOutDir: true },
  logLevel: "warn",
});
await ui({configFile:"vite.admin.config.ts",publicDir:false,build:{outDir:".local-data/preview-"+port+"/ui",emptyOutDir:false},logLevel:"warn"});
await build({
  entryPoints: ["server/preview/server.ts"],
  outfile: ".local-data/preview-"+port+"/server.mjs",
  define: { "import.meta.env": '{"DEV":false,"MODE":"production"}' },
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
});
const child = spawn(
  process.execPath,
  [".local-data/preview-"+port+"/server.mjs", ...process.argv.slice(2)],
  { stdio: "inherit", env: launchEnv },
);
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 0));
