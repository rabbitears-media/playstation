import { describe, expect, it } from "vitest";
import { afterEach, vi } from "vitest";
import { columnsOf, gridWindow, measureGrid } from "./grid-window";

describe("columnsOf", () => {
  it("counts the tiles sharing the first one's row", () => {
    expect(columnsOf([100, 100, 100, 640, 640, 640])).toBe(3);
    expect(columnsOf([100.2, 99.8, 100, 640.4])).toBe(3);
  });

  it("is every tile when all share a row, and none for none", () => {
    expect(columnsOf([100, 100])).toBe(2);
    expect(columnsOf([])).toBe(0);
  });
});

describe("gridWindow", () => {
  // 100 tiles in 7 columns: 15 rows, the last holding 2; two rows visible, so two and one either way.
  const at = (focused: number) => gridWindow(100, 7, focused, 2);

  it("reaches visible rows and one more each way from the focused row", () => {
    // Focused row 6 (tile 42): rows 3 to 9.
    expect(at(42)).toEqual({ start: 21, end: 70, before: 3, after: 5 });
    expect(at(48)).toEqual({ start: 21, end: 70, before: 3, after: 5 });
    expect(at(49)).toEqual({ start: 28, end: 77, before: 4, after: 4 });
  });

  it("starts at the first row at the top", () => {
    expect(at(0)).toEqual({ start: 0, end: 28, before: 0, after: 11 });
    expect(at(21)).toEqual({ start: 0, end: 49, before: 0, after: 8 });
  });

  it("ends with the last, partial row at the bottom", () => {
    expect(at(99)).toEqual({ start: 77, end: 100, before: 11, after: 0 });
    expect(at(90)).toEqual({ start: 63, end: 100, before: 9, after: 0 });
  });

  it("holds one more row each way, so a move off the focused row has a tile to reach", () => {
    for (let focused = 0; focused < 100; focused++) {
      const { start, end } = at(focused);
      const row = Math.floor(focused / 7);
      expect(start / 7).toBeLessThanOrEqual(Math.max(0, row - 1));
      expect(Math.ceil(end / 7)).toBeGreaterThanOrEqual(Math.min(15, row + 2));
    }
  });

  it("leaves out nothing when it all fits", () => {
    expect(gridWindow(20, 7, 10, 2)).toEqual({ start: 0, end: 20, before: 0, after: 0 });
  });

  it("clamps a focused index past either end", () => {
    expect(at(-5)).toEqual(at(0));
    expect(at(500)).toEqual(at(99));
  });

  it("is empty for an empty grid or no columns", () => {
    expect(gridWindow(0, 7, 0, 2)).toEqual({ start: 0, end: 0, before: 0, after: 0 });
    expect(gridWindow(10, 0, 0, 2)).toEqual({ start: 0, end: 0, before: 0, after: 0 });
  });

  it("adds up to every row", () => {
    for (const [count, cols] of [
      [100, 7],
      [8, 7],
      [1, 7],
      [49, 7],
      [30, 4],
    ]) {
      const { start, end, before, after } = gridWindow(count, cols, count - 1, 1);
      expect(before + Math.ceil((end - start) / cols) + after).toBe(Math.ceil(count / cols));
    }
  });
});

describe("measureGrid", () => {
  afterEach(() => vi.restoreAllMocks());

  // A grid of 2 columns and 2 rows, 600 layout pixels apart, drawn at scale in a 900px scroller.
  function grid(scale: number) {
    const scroller = document.createElement("div");
    scroller.dataset.scroll = "";
    const el = document.createElement("div");
    scroller.append(el);
    document.body.append(scroller);
    for (let i = 0; i < 4; i++) el.append(document.createElement("div"));
    const rect = (top: number, width: number, height: number) =>
      ({ top, width, height }) as DOMRect;
    [...el.children].forEach((c, i) =>
      vi
        .spyOn(c, "getBoundingClientRect")
        .mockReturnValue(rect(Math.floor(i / 2) * 600 * scale, 200 * scale, 500 * scale)),
    );
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue(rect(0, 1000 * scale, 0));
    vi.spyOn(el, "offsetWidth", "get").mockReturnValue(1000);
    vi.spyOn(scroller, "clientHeight", "get").mockReturnValue(900);
    return el;
  }

  it("reads the pitch in layout pixels under a scaled root", () => {
    expect(measureGrid(grid(1))).toMatchObject({ cols: 2, pitch: 600, visibleRows: 2 });
    expect(measureGrid(grid(0.5))).toMatchObject({ cols: 2, pitch: 600, visibleRows: 2 });
  });
});
