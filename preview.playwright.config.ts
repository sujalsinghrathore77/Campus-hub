import { defineConfig } from "@playwright/test";
const port = 5197;
export default defineConfig({
  testDir: "./e2e",
  testMatch: "preview-flow.pw.ts",
  projects: [{ name: "shared" }, { name: "device-local" }, { name:"audit-webkit", use:{browserName:"webkit"} }],
  workers: 1,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:" + port,
    viewport: { width: 390, height: 844 },
    timezoneId: "Asia/Kolkata",
  },
  reporter: "list",
  webServer: {
    command: "npm run preview:local",
    env: { CAMPUS_PREVIEW_PORT: String(port) },
    url: "http://127.0.0.1:" + port + "/__preview/workspace",
    reuseExistingServer: false,
  },
});
