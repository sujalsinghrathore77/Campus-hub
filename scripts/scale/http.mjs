import { build } from "esbuild";
import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
const dir = ".local-data/http-build-" + crypto.randomUUID();
await mkdir(dir, { recursive: true });
for (const [entry, name] of [
  ["server/scale/httpInstance.ts", "http-instance.mjs"],
  ["server/scale/httpBench.ts", "http-bench.mjs"],
])
  await build({
    entryPoints: [entry],
    outfile: dir + "/" + name,
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
    define: { "import.meta.env": '{"DEV":false,"MODE":"production"}' },
    plugins:
      process.env.CAMPUS_BENCH_OLD_API === "1"
        ? [
            {
              name: "captured-before-policy",
              setup(b) {
                b.onLoad({ filter: /server\/http\/api\.ts$/ }, async () => ({
                  contents: await readFile(
                    ".local-data/pre-nat-api.ts",
                    "utf8",
                  ),
                  loader: "ts",
                  resolveDir: path.resolve("server/http"),
                }));
              },
            },
          ]
        : [],
  });
const c = spawn(
  process.execPath,
  [dir + "/http-bench.mjs", ...process.argv.slice(2)],
  { stdio: "inherit" },
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => c.kill(signal));
c.on("exit", (code) => process.exit(code ?? 1));
