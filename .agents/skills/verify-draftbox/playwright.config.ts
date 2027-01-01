import { defineConfig, devices } from "@playwright/test";

// The first of the four ports that the application of a drive listens on.
// Not the ports of mise run dev or of mise run e2e, which may be running.
export const PORT = 9543;

export const APP = `https://draftbox.localhost:${PORT}`;

// Where the application of a drive keeps what it stores: emptied when the
// next drive starts.
const DATA = ".dev/verify";

export default defineConfig({
  testDir: "../../..",
  // The drives that are kept, and those written for one change.
  testMatch: [
    ".agents/skills/verify-draftbox/drives/*.spec.ts",
    ".dev/drives/*.spec.ts",
  ],
  // Not the copies of the drives that a run of mise run mutate leaves.
  testIgnore: "**/.stryker-tmp/**",
  // One application for the whole run: its drives share a database.
  workers: 1,
  timeout: 60_000,
  reporter: [["list"]],
  outputDir: "../../../.dev/verify-results",
  use: {
    baseURL: APP,
    // The certificate comes from an authority that mkcert keeps on this
    // machine, which the browsers of Playwright do not ask about.
    ignoreHTTPSErrors: true,
    // With no window, Chromium refuses the clipboard that a click gives
    // in one.
    permissions: ["clipboard-write"],
  },
  projects: [
    { name: "desktop", use: devices["Desktop Chrome"] },
    { name: "phone", use: devices["Pixel 7"] },
  ],
  webServer: {
    // The whole application as mise run dev runs it, on data of its own
    // that no earlier drive left. It stops when the run is gone.
    command: `rm -rf ${DATA} && exec node dev/run.ts --until-stdin-ends`,
    cwd: "../../..",
    env: { DRAFTBOX_DEV_DATA: DATA, DRAFTBOX_DEV_PORT: String(PORT) },
    url: `${APP}/api/session`,
    ignoreHTTPSErrors: true,
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 20_000 },
    timeout: 60_000,
  },
});
