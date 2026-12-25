declare const __APP_VERSION__: string | undefined;

/** `M.m.N`: package.json's `M.m` and the commit count, which the build stamps. */
export const APP_VERSION: string =
  typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0-dev";
