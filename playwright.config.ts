import { defineConfig, devices } from "@playwright/test";

// The first of the four ports that the application of a run listens on.
// Not the ports of mise run dev, which may be running.
export const PORT = 9443;

export const APP = `https://draftbox.localhost:${PORT}`;
export const PROTOTYPES = `prototypes.localhost:${PORT}`;

const { CI } = process.env;

// Where the application of a run keeps what it stores.
const DATA = ".dev/e2e";

export default defineConfig({
  testDir: "e2e",
  // One application for the whole run: its tests share a database.
  workers: 1,
  // A browser takes its time to start on a busy machine.
  timeout: 60_000,
  forbidOnly: CI !== undefined,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: APP,
    // The certificate comes from an authority that mkcert keeps on this
    // machine, which the browsers of Playwright do not ask about.
    ignoreHTTPSErrors: true,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      // With no window, Chromium refuses the clipboard that a click gives
      // in one. The two others know no such permission, and need none.
      use: { ...devices["Desktop Chrome"], permissions: ["clipboard-write"] },
    },
    { name: "firefox", use: devices["Desktop Firefox"] },
    { name: "webkit", use: devices["Desktop Safari"] },
  ],
  webServer: {
    // The whole application as mise run dev runs it, on data of its own
    // that no earlier run left. It stops when this run is gone, however
    // it went.
    command: `rm -rf ${DATA} && exec node dev/run.ts --until-stdin-ends`,
    env: { DRAFTBOX_DEV_DATA: DATA, DRAFTBOX_DEV_PORT: String(PORT) },
    url: `${APP}/api/session`,
    ignoreHTTPSErrors: true,
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 20_000 },
    timeout: 60_000,
  },
});
