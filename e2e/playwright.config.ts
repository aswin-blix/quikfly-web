// The interconnect tests' browser side (docs/interconnect-test-plan.md): the website and the admin panel against the
// LOCAL API, at phone width and on a desktop. The API must already run (npm run dev:api); the website (:3200) and the
// admin panel (:3300) are started here (or reused), pointed at the local API, never production.
//   npx playwright test -c e2e                one run of everything
//   npx playwright test -c e2e quick-parcel   one file
import { defineConfig, devices } from "@playwright/test";
import { ADMIN, API, WEB } from "./web/support";

export default defineConfig({
  testDir: "./web",
  outputDir: "./test-results",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  // One local D1 and one captain: run in order.
  workers: 1,
  fullyParallel: false,
  reporter: [["list"], ["html", { outputFolder: "./playwright-report", open: "never" }]],
  globalSetup: "./web/global-setup.ts",
  globalTeardown: "./web/global-teardown.ts",
  use: { baseURL: WEB, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 860 } } },
  ],
  webServer: [
    { command: `npx next dev --port ${new URL(WEB).port}`, cwd: "../apps/web", url: `${WEB}/parcels`, env: { NEXT_PUBLIC_API_URL: API }, reuseExistingServer: true, timeout: 180_000 },
    { command: `npx next dev --port ${new URL(ADMIN).port}`, cwd: "../apps/admin", url: `${ADMIN}/login`, env: { NEXT_PUBLIC_API_URL: API }, reuseExistingServer: true, timeout: 180_000 },
  ],
});
