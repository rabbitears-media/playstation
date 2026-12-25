import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { markOf, showStep, stateStep, wedgePath, type Mark } from "./watch-mark";

// The server's cases, which every client's tests check; tests run from the repo's root.
const vectors = JSON.parse(readFileSync("test/resources/watch-step.json", "utf8")) as {
  titles: {
    name: string;
    watched: boolean;
    positionMs: number;
    durationMs: number | null;
    step: number;
  }[];
  containers: { name: string; total: number; watched: number; started: boolean; step: number }[];
};

const ID = "00000000-0000-4000-8000-000000000001";
const AT = "2026-12-24T00:00:00Z";

// What the mark of a fixture's step must be, by the rule every client draws.
const expected = (step: number): Mark | undefined =>
  step === 0
    ? { kind: "dot" }
    : step === 100
      ? undefined
      : { kind: "wedge", path: wedgePath(step) };

describe("a title's mark", () => {
  it.each(vectors.titles)("$name is step $step", (c) => {
    // A state without the API's watchStep, so the client counts it.
    const step = stateStep(
      { itemId: ID, watched: c.watched, positionMs: c.positionMs, playCount: 0, changedAt: AT },
      c.durationMs ?? undefined,
    );
    expect(step).toBe(c.step);
    expect(markOf(step)).toEqual(expected(c.step));
  });

  it("takes the step the API sends over counting", () => {
    const w = { itemId: ID, watched: false, positionMs: 1, playCount: 0, changedAt: AT };
    expect(stateStep({ ...w, watchStep: 60 }, 1000)).toBe(60);
  });

  it("is a dot with no watch state", () => {
    expect(markOf(stateStep(undefined))).toEqual({ kind: "dot" });
  });
});

describe("a show's mark", () => {
  it.each(vectors.containers)("$name is step $step", (c) => {
    const step = showStep({
      showId: ID,
      seasons: 1,
      episodes: c.total,
      unwatched: c.total - c.watched,
      inProgress: c.started,
    });
    expect(step).toBe(c.step);
    expect(markOf(step)).toEqual(expected(c.step));
  });

  it("is none for a show its progress omits", () => {
    expect(markOf(showStep(undefined))).toBeUndefined();
  });
});

describe("markOf", () => {
  it("is none for what carries no step", () => {
    expect(markOf(undefined)).toBeUndefined();
  });

  it("takes the next step up for one off the grid of fives", () => {
    expect(markOf(51)).toEqual({ kind: "wedge", path: wedgePath(55) });
  });
});

describe("wedgePath", () => {
  // The same paths as the circle-wedge icons the other clients draw.
  it("starts at the step's angle clockwise from 12 o'clock and fills back to 12", () => {
    expect(wedgePath(5)).toBe("M12 12 L15.09 2.489 A10 10 0 1 1 12 2 Z");
    expect(wedgePath(25)).toBe("M12 12 L22 12 A10 10 0 1 1 12 2 Z");
    expect(wedgePath(50)).toBe("M12 12 L12 22 A10 10 0 0 1 12 2 Z");
    expect(wedgePath(75)).toBe("M12 12 L2 12 A10 10 0 0 1 12 2 Z");
    expect(wedgePath(95)).toBe("M12 12 L8.91 2.489 A10 10 0 0 1 12 2 Z");
  });
});
