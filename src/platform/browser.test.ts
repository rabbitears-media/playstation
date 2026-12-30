import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserPlatform } from "./browser";
import type { Action } from "./platform";

let pads: (Gamepad | null)[];
let frames: Map<number, FrameRequestCallback>;

const pad = (mapping: GamepadMappingType, ...down: number[]) =>
  ({
    mapping,
    buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: down.includes(i) })),
  }) as unknown as Gamepad;

const step = () => {
  const due = [...frames.values()];
  frames.clear();
  due.forEach((cb) => cb(0));
};

beforeEach(() => {
  pads = [];
  frames = new Map();
  let id = 0;
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => pads });
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.set(++id, cb);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (n: number) => frames.delete(n));
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete (navigator as Partial<Navigator>).getGamepads;
});

describe("browser input", () => {
  it("polls gamepads only while a standard-mapping one is connected", () => {
    const got: Action[] = [];
    const unlisten = browserPlatform().input.listen((a) => got.push(a));
    expect(frames.size).toBe(0);

    pads = [pad("")];
    window.dispatchEvent(new Event("gamepadconnected"));
    expect(frames.size).toBe(0);

    pads = [pad(""), pad("standard", 0)];
    window.dispatchEvent(new Event("gamepadconnected"));
    window.dispatchEvent(new Event("gamepadconnected"));
    expect(frames.size).toBe(1);
    step();
    expect(got).toEqual(["select"]);
    expect(frames.size).toBe(1);

    pads = [pad(""), null];
    window.dispatchEvent(new Event("gamepaddisconnected"));
    step();
    expect(frames.size).toBe(0);
    unlisten();
  });

  it("polls a pad connected before listening, until unlistened", () => {
    pads = [pad("standard")];
    const unlisten = browserPlatform().input.listen(() => {});
    expect(frames.size).toBe(1);
    unlisten();
    expect(frames.size).toBe(0);
    window.dispatchEvent(new Event("gamepadconnected"));
    expect(frames.size).toBe(0);
  });
});
