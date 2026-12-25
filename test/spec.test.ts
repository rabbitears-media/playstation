import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse } from "yaml";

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
