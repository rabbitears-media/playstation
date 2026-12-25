import { describe, expect, it } from "vitest";
import { FIRST_REPEAT_MS, REPEAT_MS, gamepadReader, keyAction } from "./keys";
import type { Action } from "./platform";

describe("keyAction", () => {
  it.each<[string, Action]>([
    ["ArrowUp", "up"],
    ["ArrowDown", "down"],
    ["ArrowLeft", "left"],
    ["ArrowRight", "right"],
    ["Enter", "select"],
    ["Escape", "back"],
    ["BrowserBack", "back"],
    ["GoBack", "back"],
    ["MediaPlayPause", "playPause"],
    ["MediaPlay", "playPause"],
    ["MediaPause", "playPause"],
    ["ContextMenu", "menu"],
  ])("maps %s to %s", (key, action) => {
    expect(keyAction(key)).toBe(action);
  });

  it("maps a key it does not know to nothing", () => {
    expect(keyAction("a")).toBeUndefined();
    expect(keyAction("Tab")).toBeUndefined();
  });
});

// The W3C standard gamepad mapping's indexes.
const SELECT = 0;
const BACK = 1;
const MENU = 9;
const UP = 12;
const DOWN = 13;
const LEFT = 14;
const RIGHT = 15;

const down =
  (...buttons: number[]) =>
  (i: number) =>
    buttons.includes(i);

describe("gamepadReader", () => {
  const t0 = 1000;

  it.each<[number, Action]>([
    [UP, "up"],
    [DOWN, "down"],
    [LEFT, "left"],
    [RIGHT, "right"],
    [SELECT, "select"],
    [BACK, "back"],
    [MENU, "menu"],
  ])("reads button %i as %s, once as it goes down", (button, action) => {
    const read = gamepadReader();
    expect(read(down(), t0)).toEqual([]);
    expect(read(down(button), t0 + 1)).toEqual([action]);
    expect(read(down(button), t0 + 2)).toEqual([]);
  });

  it("repeats a held direction after FIRST_REPEAT_MS, then every REPEAT_MS", () => {
    const read = gamepadReader();
    const held = down(RIGHT);
    expect(read(held, t0)).toEqual(["right"]);
    expect(read(held, t0 + FIRST_REPEAT_MS - 1)).toEqual([]);
    expect(read(held, t0 + FIRST_REPEAT_MS)).toEqual(["right"]);
    expect(read(held, t0 + FIRST_REPEAT_MS + REPEAT_MS - 1)).toEqual([]);
    expect(read(held, t0 + FIRST_REPEAT_MS + REPEAT_MS)).toEqual(["right"]);
    expect(read(held, t0 + FIRST_REPEAT_MS + 2 * REPEAT_MS - 1)).toEqual([]);
    expect(read(held, t0 + FIRST_REPEAT_MS + 2 * REPEAT_MS)).toEqual(["right"]);
  });

  it("acts at once on a press after a release, and waits FIRST_REPEAT_MS again to repeat", () => {
    const read = gamepadReader();
    read(down(UP), t0);
    read(down(UP), t0 + FIRST_REPEAT_MS);
    const t1 = t0 + FIRST_REPEAT_MS + 1;
    expect(read(down(), t1)).toEqual([]);
    expect(read(down(UP), t1 + 1)).toEqual(["up"]);
    expect(read(down(UP), t1 + 1 + REPEAT_MS)).toEqual([]);
    expect(read(down(UP), t1 + 1 + FIRST_REPEAT_MS)).toEqual(["up"]);
  });

  it.each([SELECT, BACK, MENU])("never repeats button %i while held", (button) => {
    const read = gamepadReader();
    expect(read(down(button), t0)).toHaveLength(1);
    for (const t of [FIRST_REPEAT_MS, FIRST_REPEAT_MS + REPEAT_MS, 10_000])
      expect(read(down(button), t0 + t)).toEqual([]);
  });

  it("times each of two buttons held together from its own press", () => {
    const read = gamepadReader();
    expect(read(down(UP), t0)).toEqual(["up"]);
    const tRight = t0 + REPEAT_MS;
    expect(read(down(UP, RIGHT), tRight)).toEqual(["right"]);
    expect(read(down(UP, RIGHT), t0 + FIRST_REPEAT_MS)).toEqual(["up"]);
    expect(read(down(UP, RIGHT), tRight + FIRST_REPEAT_MS - 1)).toEqual([]);
    expect(read(down(UP, RIGHT), tRight + FIRST_REPEAT_MS)).toEqual(["up", "right"]);

    // A select pressed and held meanwhile acts once and leaves the direction's repeats alone.
    const tSelect = tRight + FIRST_REPEAT_MS + 1;
    expect(read(down(UP, RIGHT, SELECT), tSelect)).toEqual(["select"]);
    expect(read(down(UP, SELECT), tRight + FIRST_REPEAT_MS + REPEAT_MS)).toEqual(["up"]);
  });
});
