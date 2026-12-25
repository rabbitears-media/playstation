import { defineConfig } from "@playwright/test";
import smoke from "./playwright.config";

// The smoke tests' app and browser; each *.shots.ts writes its PNGs to screenshots/tv/ with shoot().
export default defineConfig({
  ...smoke,
  testMatch: /\.shots\.ts$/,
  timeout: 180_000,
});
