import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADULT, FakeServer, testModel } from "../app/test-server";
import { moveFocus, remember } from "./focus";
import { ModelContext } from "./model-context";
import { NavProvider } from "./nav";
import { TileGrid } from "./tiles";

const COLS = 7;
const PITCH = 460;
const VIEW = 900;

const tiles = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `t${i}`, title: `t${i}`, line: "" }));

/** The tile numbers mounted. */
const mounted = () =>
  [...document.querySelectorAll<HTMLElement>(".tile")].map((t) =>
    Number(t.dataset.testid!.slice(6)),
  );

const focused = () => Number(document.activeElement?.getAttribute("data-testid")?.slice(6));

/** Presses dir n times; whether the last moved focus. */
function press(dir: "up" | "down", n = 1) {
  let moved = false;
  for (let i = 0; i < n; i++) act(() => void (moved = moveFocus(dir)));
  return moved;
}

const grid = () => document.querySelector<HTMLElement>(".grid")!;

const model = testModel(new FakeServer(), "token");
model.chooseProfile(ADULT);

function ui(list: ReturnType<typeof tiles>) {
  return (
    <ModelContext.Provider value={model}>
      <QueryClientProvider client={client}>
        <NavProvider>
          <div data-layer data-scroll>
            <TileGrid tiles={list} />
          </div>
        </NavProvider>
      </QueryClientProvider>
    </ModelContext.Provider>
  );
}

const client = new QueryClient();

function show(n: number) {
  return render(ui(tiles(n)));
}

const onFocus = (e: FocusEvent) => remember(e.target as Element);

// jsdom lays nothing out: place tile n in COLS columns by the number in its id, whatever is mounted.
function layout() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const n = Number(this.dataset.testid?.slice(6));
    const [left, top, width, height] =
      this.dataset.layer !== undefined
        ? [0, 0, 1920, 1080]
        : this.dataset.above !== undefined
          ? [0, -500, 200, 100]
          : this.classList.contains("tile")
            ? [(n % COLS) * 250, Math.floor(n / COLS) * PITCH, 220, 400]
            : [0, 0, 0, 0];
    const r = {
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
    };
    return { ...r, toJSON: () => r };
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.hasAttribute("data-scroll") ? VIEW : 0;
  });
}

beforeEach(() => document.addEventListener("focusin", onFocus));
afterEach(() => {
  document.removeEventListener("focusin", onFocus);
  cleanup();
  vi.restoreAllMocks();
});

describe("TileGrid", () => {
  it("mounts every tile where it has no layout to read", () => {
    show(200);
    expect(mounted()).toHaveLength(200);
    expect(grid().style.paddingBottom).toBe("");
  });

  it("mounts every tile of a short grid", () => {
    layout();
    show(40);
    expect(mounted()).toHaveLength(40);
  });

  it("mounts the rows around the focused one, padding the rest", () => {
    layout();
    show(200);
    // 29 rows; two visible, so rows 0 to 3 at the top.
    expect(mounted()).toEqual(Array.from({ length: 28 }, (_, i) => i));
    expect(grid().style.paddingTop).toBe("0px");
    expect(grid().style.paddingBottom).toBe(`${25 * PITCH}px`);

    act(() => screen.getByTestId("tile-t0").focus());
    press("down", 14);
    // Row 14 and three rows either way.
    expect(focused()).toBe(98);
    expect(mounted()).toEqual(Array.from({ length: 49 }, (_, i) => 77 + i));
    expect(grid().style.paddingTop).toBe(`${11 * PITCH}px`);
    expect(grid().style.paddingBottom).toBe(`${11 * PITCH}px`);
  });

  it("is reached row by row by D-pad Down and Up, to the last tile and back", () => {
    layout();
    show(200);
    act(() => screen.getByTestId("tile-t3").focus());
    for (let n = 10; n < 200; n += COLS) {
      expect(press("down")).toBe(true);
      expect(focused()).toBe(n);
      expect(mounted()).toContain(Math.min(n + COLS, 199));
    }
    expect(press("down")).toBe(false);
    for (let n = 199; n > 3; n -= COLS) {
      expect(press("up")).toBe(true);
      expect(focused()).toBe(n - COLS);
      expect(mounted()).toContain(Math.max(n - 2 * COLS, 0));
    }
  });

  it("hands focus back to the tile last focused in it, still mounted", () => {
    layout();
    show(200);
    const above = document.createElement("button");
    above.dataset.focusable = "";
    above.dataset.above = "";
    document.querySelector("[data-layer]")!.prepend(above);
    act(() => screen.getByTestId("tile-t0").focus());
    press("down", 8);
    expect(focused()).toBe(56);
    act(() => above.focus());
    expect(press("down")).toBe(true);
    expect(focused()).toBe(56);
  });

  it("keeps the focused tile mounted as a grid grows past the long threshold", () => {
    layout();
    const { rerender } = show(48);
    act(() => screen.getByTestId("tile-t30").focus());
    rerender(ui(tiles(49)));
    expect(mounted()).toContain(30);
    expect(focused()).toBe(30);
  });

  it("follows the focused tile where titles are added above it", () => {
    layout();
    const { rerender } = show(200);
    act(() => screen.getByTestId("tile-t0").focus());
    press("down", 14);
    expect(focused()).toBe(98);
    const added = Array.from({ length: 100 }, (_, i) => ({
      id: `t${1000 + i}`,
      title: "",
      line: "",
    }));
    rerender(ui([...added, ...tiles(200)]));
    expect(mounted()).toContain(98);
    expect(focused()).toBe(98);
  });
});
