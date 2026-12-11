import { execFileSync } from "node:child_process";
export function buildInfo() {
  return {
    date: new Date().toISOString(),
    commit: execFileSync("git", ["rev-parse", "--short=12", "HEAD"], {
      encoding: "utf8",
    }).trim(),
  };
}
