import { defineConfig } from "@playwright/test";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
const db =
  process.env.TEST_WORKER_INDEX === undefined
    ? join(tmpdir(), "campus-eval-" + randomUUID() + ".sqlite")
    : process.env.CAMPUS_EVAL_FIXTURE!;
process.env.CAMPUS_EVAL_FIXTURE = db;
const port = process.env.CAMPUS_EVAL_PORT ?? "5198";
const baseURL = "http://127.0.0.1:" + port;
export default defineConfig({
  testDir: "./e2e",
  testMatch: "booking-evaluation.*.pw.ts",
  workers: 1,
  timeout: 90000,
  expect: { timeout: 10000 },
  use: {
    trace: "retain-on-failure",
    actionTimeout: 10000,
    baseURL,
    viewport: { width: 390, height: 844 },
    timezoneId: "Asia/Kolkata",
  },
  reporter: "list",
  webServer: {
    command: "npm run preview:local",
    url: baseURL + "/__preview/workspace",
    env: { CAMPUS_PREVIEW_PORT: port, CAMPUS_PREVIEW_DB_FILE: db },
  },
});
