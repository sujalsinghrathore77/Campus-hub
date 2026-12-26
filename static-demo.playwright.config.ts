import { readFileSync } from "node:fs";
import { defineConfig } from "@playwright/test";
const scope: string = JSON.parse(readFileSync("dist-demo/manifest.webmanifest", "utf8")).scope;
export default defineConfig({
  testDir: "./e2e",
  testMatch: "static-demo.journey.ts",
  workers: 1,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5198",
    viewport: { width: 390, height: 844 },
    timezoneId: "Asia/Kolkata",
  },
  webServer: {
    command: "npm run serve:demo",
    env: { CAMPUS_DEMO_PORT: "5198" },
    url: "http://127.0.0.1:5198" + scope,
    reuseExistingServer: false,
  },
});
