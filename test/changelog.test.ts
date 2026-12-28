// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

type Day = { date: string; changes: string[] };

const entries: Day[] = JSON.parse(
  readFileSync(new URL("../changelog-playstation.json", import.meta.url), "utf8"),
);

const overLimits = (days: Day[]) =>
  days.flatMap(({ date, changes }) => [
    ...(changes.length > 12 ? [`${date} has ${changes.length} entries`] : []),
    ...changes.filter((c) => c.length > 80).map((c) => `${date}: ${c}`),
  ]);

it("has at most 12 entries a day, each at most 80 characters", () => {
  expect(overLimits(entries)).toEqual([]);
});

it("allows 12 entries of 80 characters and no more", () => {
  const day = (changes: string[]) => [{ date: "2026-12-05", changes }];
  const long = "x".repeat(81);
  expect(overLimits(day(Array.from({ length: 12 }, (_, i) => `${i}`.padEnd(80, "x"))))).toEqual([]);
  expect(overLimits(day([long]))).toEqual([`2026-12-05: ${long}`]);
  expect(overLimits(day(Array.from({ length: 13 }, String)))).toEqual([
    "2026-12-05 has 13 entries",
  ]);
});
