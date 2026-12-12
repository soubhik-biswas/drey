import { defineConfig } from "@playwright/test";

const PORT = 3217;

export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: "list",
  use: { baseURL: `http://127.0.0.1:${PORT}`, browserName: "chromium", viewport: { width: 1440, height: 900 } },
  webServer: { command: `npx next start -p ${PORT}`, url: `http://127.0.0.1:${PORT}/organise`, reuseExistingServer: !process.env.CI, timeout: 120_000 },
});
