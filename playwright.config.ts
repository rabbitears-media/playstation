import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

// The app built from this checkout, served by `vite preview`, in a 1920x1080 page as a TV draws it.
const PORT = 4318;
// Where Playwright's "chrome" channel finds Google Chrome on Linux and on macOS.
const CHROME = [
  "/opt/google/chrome/chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

export default defineConfig({
  testDir: "e2e",
  testMatch: /\.spec\.ts$/,
  timeout: 90_000,
  workers: 1,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1920, height: 1080 },
    headless: true,
    // Google Chrome plays H.264, which the bundled Chromium cannot.
    channel: !process.env.CI || CHROME.some((p) => existsSync(p)) ? "chrome" : undefined,
    launchOptions: {
      // The server sends no CORS headers: a packaged console app is no cross-origin page.
      args: ["--disable-web-security", "--autoplay-policy=no-user-gesture-required"],
    },
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npm exec -- vite build && npm exec -- vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    timeout: 180_000,
  },
});
