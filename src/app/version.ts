declare const __APP_VERSION__: string | undefined;

/** `M.m.N`: package.json's `M.m` and the commit count, which the build stamps. */
export const APP_VERSION: string =
  typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0-dev";

/** The client this app is to the server, by the spec's `device` security scheme. */
export const CLIENT_NAME = "playstation";

/** The server API this build is written against: the core package's version, which a unit test holds it to. */
export const API_VERSION = "0.63.0";

/**
 * The oldest server this build supports: the release whose skip segments the player reads, and the
 * one the changelog names. A server older than it that answers with what this build can't use is
 * told to update.
 */
export const SERVER_FLOOR = "0.60.0";

/** Whether version is older than floor, part by part; a version that ends where another goes on is the older. */
export function precedes(version: string, floor: string): boolean {
  const a = numbers(version);
  const b = numbers(floor);
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] < b[i];
  return a.length < b.length;
}

const numbers = (v: string) => v.split(".").map((p) => parseInt(p, 10) || 0);
