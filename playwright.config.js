import { defineConfig, devices } from "@playwright/test";

process.env.NEXT_PUBLIC_DATABASE_TYPE = "localStorage";

// Shared secret for the questionnaire Client preview. Both the test process (which mints
// tokens) and the dev server (which verifies them) must use the same value.
const previewSecret = process.env.PREVIEW_TOKEN_SECRET || "playwright-questionnaire-preview-secret";
process.env.PREVIEW_TOKEN_SECRET = previewSecret;

const e2ePort = process.env.E2E_PORT || "5000";
const baseURL = `http://127.0.0.1:${e2ePort}`;
const webServerCommand =
  process.env.PLAYWRIGHT_SERVER_COMMAND ||
  (e2ePort === "5000"
    ? "pnpm dev"
    : `pnpm exec next dev --webpack -p ${e2ePort}`);

export default defineConfig({
  testDir: "./e2e",
  timeout: 600_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 90_000,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 1000 },
      },
    },
  ],
  webServer: {
    command: webServerCommand,
    url: `${baseURL}/login`,
    timeout: 120_000,
    reuseExistingServer: false,
    env: {
      NEXT_PUBLIC_DATABASE_TYPE: "localStorage",
      NEXT_DIST_DIR: ".next-e2e",
      PREVIEW_TOKEN_SECRET: previewSecret,
    },
  },
});
