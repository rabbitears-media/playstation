import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { API_VERSION, precedes, SERVER_FLOOR } from "../src/app/version";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// The package's exports do not expose its package.json.
const core: string = JSON.parse(read("../node_modules/@rabbit-ears/core/package.json")).version;

it("pins openapi.yaml to the installed core's server release", () => {
  expect(parse(read("../openapi.yaml")).info.version).toBe(core);
});

it("depends on core by a URL naming that same release", () => {
  const pkg = JSON.parse(read("../package.json"));
  expect(pkg.dependencies["@rabbit-ears/core"]).toContain(`/v${core}/rabbit-ears-core-${core}.tgz`);
});

it("names the core's release as the server this build is written against", () => {
  expect(API_VERSION).toBe(core);
  expect(precedes(API_VERSION, SERVER_FLOOR)).toBe(false);
});

it("orders versions part by part", () => {
  expect(precedes("0.59.1", "0.60.0")).toBe(true);
  expect(precedes("0.9.0", "0.60.0")).toBe(true);
  expect(precedes("0.60.0", "0.60.0")).toBe(false);
  expect(precedes("0.60.1", "0.60.0")).toBe(false);
  expect(precedes("1.0.0", "0.60.0")).toBe(false);
  expect(precedes("0.60", "0.60.0")).toBe(true);
});
