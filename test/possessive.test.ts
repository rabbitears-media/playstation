// @vitest-environment node
import { possessive } from "@rabbit-ears/core/format";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// The server's fixtures/possessive.json, which `make core` copies here.
const { cases } = JSON.parse(
  readFileSync(new URL("resources/possessive.json", import.meta.url), "utf8"),
) as { cases: { case: string; name: string; possessive: string }[] };

it("has the server's cases", () => expect(cases).toHaveLength(20));

it.each(cases)("$case", ({ name, possessive: want }) => expect(possessive(name)).toBe(want));
