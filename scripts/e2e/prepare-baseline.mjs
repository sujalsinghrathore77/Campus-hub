import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  symlink,
  readdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
const root = process.cwd(),
  dir = await mkdtemp(path.join(tmpdir(), "campus-png-baseline-")),
  source = path.join(dir, "source"),
  ref = process.env.CAMPUS_UI_BASELINE_REF ?? "35a7383";
await mkdir(source);
const commit = execFileSync("git", ["rev-parse", ref], {
  encoding: "utf8",
}).trim();
execFileSync("git", [
  "archive",
  "--format=tar",
  "-o",
  path.join(dir, "source.tar"),
  commit,
]);
execFileSync("tar", ["xf", path.join(dir, "source.tar"), "-C", source]);
await symlink(
  path.join(root, "node_modules"),
  path.join(source, "node_modules"),
  "dir",
);
const output = execFileSync(
  process.execPath,
  [path.join(root, "node_modules/vite/bin/vite.js"), "build"],
  { cwd: source, encoding: "utf8" },
);
await mkdir(".local-data/e2e", { recursive: true });
await writeFile(".local-data/e2e/baseline-build.log", output);
await writeFile(".local-data/e2e/baseline-path", path.join(source, "dist"));
await writeFile(
  ".local-data/e2e/baseline-meta.json",
  JSON.stringify(
    {
      commit,
      source,
      lockfile: crypto
        .createHash("sha256")
        .update(await readFile(path.join(source, "package-lock.json")))
        .digest("hex"),
    },
    null,
    2,
  ),
);
const hashes = async (folder) =>
  Object.fromEntries(
    await Promise.all(
      (await readdir(folder)).sort().map(async (name) => [
        name,
        crypto
          .createHash("sha256")
          .update(await readFile(path.join(folder, name)))
          .digest("hex"),
      ]),
    ),
  );
const meta = JSON.parse(
  await readFile(".local-data/e2e/baseline-meta.json", "utf8"),
);
meta.installedLockfile = crypto
  .createHash("sha256")
  .update(await readFile(path.join(root, "package-lock.json")))
  .digest("hex");
meta.baselineAssets = await hashes(path.join(source, "dist/assets"));
meta.currentAssets = await hashes(path.join(root, "dist/assets"));
await writeFile(
  ".local-data/e2e/baseline-meta.json",
  JSON.stringify(meta, null, 2),
);
console.log("Preserved client baseline prepared at " + commit);
