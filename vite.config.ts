import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

// M.m from package.json's version "M.m.0", N the commit count.
const version = () => {
  const mm = JSON.parse(readFileSync("package.json", "utf8")).version.replace(/\.0$/, "");
  let n = "0";
  try {
    n = execSync("git rev-list --count HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    // Not a git checkout: build 0.
  }
  return `${mm}.${n}`;
};

export default defineConfig({
  // Relative asset paths, so the bundle loads from wherever a package puts it.
  base: "./",
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version()) },
  build: { outDir: "build/app", target: "es2019" },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}", "test/**/*.test.{ts,tsx}"],
    // The core package's ES modules import without file extensions, which Node cannot resolve.
    server: { deps: { inline: ["@rabbit-ears/core"] } },
  },
});
