// Browser tests for the UI demo page: `npm run test:e2e`. Serves the repo with tools/serve.mjs.
import { defineConfig, devices } from "@playwright/test";

const PORT = 8791;
export default defineConfig({
  testDir: "test/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "retain-on-failure", timezoneId: "America/Denver", locale: "en-US" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: { command: `node tools/serve.mjs ${PORT}`, url: `http://127.0.0.1:${PORT}/ui/demo.html`, reuseExistingServer: !process.env.CI },
});
