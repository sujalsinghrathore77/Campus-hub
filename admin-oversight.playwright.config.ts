import { defineConfig } from "@playwright/test";
const port = 5222;
export default defineConfig({
  testDir: "./e2e",
  testMatch: "admin-oversight.pw.ts",
  workers: 1,
  retries: 0,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:" + port },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 } } },
  ],
  webServer: {
    command: "npm run preview:local",
    env: { CAMPUS_PREVIEW_PORT: String(port) },
    url: "http://127.0.0.1:" + port + "/__preview/workspace",
  },
});
