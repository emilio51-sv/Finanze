import { defineConfig, devices } from "@playwright/test";

/* test end-to-end su schermo da telefono: npm run e2e */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: "http://localhost:4173/",
    locale: "it-IT",
    timezoneId: "Europe/Rome",
    trace: "off"
  },
  projects: [
    /* dimensioni, tocco e densità di un iPhone, con il motore Chromium */
    { name: "iphone", use: { ...devices["iPhone 13"], browserName: "chromium" } },
    { name: "android", use: { ...devices["Pixel 7"] } }
  ],
  webServer: { command: "node tests/e2e/server.mjs", url: "http://localhost:4173/", reuseExistingServer: !process.env.CI }
});
