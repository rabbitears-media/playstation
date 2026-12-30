import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { activeLayer, moveFocus, remember, score, type Direction } from "./focus";

type Box = Parameters<typeof score>[0];

const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

// jsdom lays nothing out: every box is zero, which focus.ts reads as not shown.
function place(el: Element, b: Box) {
  const rect = { ...b, x: b.left, y: b.top, width: b.right - b.left, height: b.bottom - b.top };
  el.getBoundingClientRect = () => ({ ...rect, toJSON: () => rect });
}

const HIDDEN = box(0, 0, 0, 0);
const SCREEN = box(0, 0, 1920, 1080);

describe("score", () => {
  // Wider than tall, so a score that swaps the axes fails.
  const from = box(1000, 500, 200, 100);

  // Per direction: a tile in line 300 px away; a nearer one 50 px along and 100 px off to the side;
  // one behind.
  const cases: [Direction, Box, Box, Box][] = [
    ["right", box(1500, 500, 200, 100), box(1250, 700, 200, 100), box(600, 500, 200, 100)],
    ["left", box(500, 500, 200, 100), box(750, 300, 200, 100), box(1500, 500, 200, 100)],
    ["down", box(1000, 900, 200, 100), box(1300, 650, 200, 100), box(1000, 100, 200, 100)],
    ["up", box(1000, 100, 200, 100), box(700, 350, 200, 100), box(1000, 900, 200, 100)],
  ];

  it.each(cases)(
    "%s: a tile in line beats a nearer one aside; one behind is not that way",
    (dir, inLine, aside, behind) => {
      const a = score(from, inLine, dir);
      const b = score(from, aside, dir);
      expect(a).toBeDefined();
      expect(b).toBeDefined();
      expect(a!).toBeLessThan(b!);
      expect(score(from, behind, dir)).toBeUndefined();
    },
  );

  it("counts a tile overlapping by a sliver as lying that way, not one overlapping more", () => {
    expect(score(from, box(1199, 500, 200, 100), "right")).toBeDefined();
    expect(score(from, box(1100, 500, 200, 100), "right")).toBeUndefined();
  });

  it("prefers, of two tiles as far that way and both overlapping, the one more centered", () => {
    const centered = score(from, box(1050, 700, 200, 100), "down");
    const offCenter = score(from, box(1150, 700, 200, 100), "down");
    expect(centered!).toBeLessThan(offCenter!);
  });
});

function tile(id: string, b: Box) {
  const el = document.createElement("button");
  el.id = id;
  el.dataset.focusable = "";
  place(el, b);
  return el;
}

function layer(b: Box, ...children: Element[]) {
  const el = document.createElement("div");
  el.dataset.layer = "";
  place(el, b);
  el.append(...children);
  document.body.append(el);
  return el;
}

/** [data-section] rows of 250x150 tiles 300 px apart, rows 300 px apart; row r's tile i is "r{r}t{i}". */
const rows = (...counts: number[]) =>
  counts.map((n, r) => {
    const row = document.createElement("div");
    row.dataset.section = "";
    for (let i = 0; i < n; i++)
      row.append(tile(`r${r}t${i}`, box(100 + i * 300, 100 + r * 300, 250, 150)));
    return row;
  });

const $ = (id: string) => document.getElementById(id)!;
const focused = () => document.activeElement?.id;

describe("moveFocus", () => {
  // As the app does: every focus is remembered by its sections.
  const onFocus = (e: FocusEvent) => remember(e.target as Element);
  beforeEach(() => document.addEventListener("focusin", onFocus));
  afterEach(() => {
    document.removeEventListener("focusin", onFocus);
    document.body.innerHTML = "";
  });

  it("moves to the nearest tile that way", () => {
    layer(SCREEN, ...rows(3));
    $("r0t0").focus();
    expect(moveFocus("right")).toBe(true);
    expect(focused()).toBe("r0t1");
    expect(moveFocus("right")).toBe(true);
    expect(focused()).toBe("r0t2");
    expect(moveFocus("left")).toBe(true);
    expect(focused()).toBe("r0t1");
  });

  it("returns false and leaves focus when nothing lies that way", () => {
    layer(SCREEN, ...rows(3));
    $("r0t2").focus();
    expect(moveFocus("right")).toBe(false);
    expect(moveFocus("up")).toBe(false);
    expect(moveFocus("down")).toBe(false);
    expect(focused()).toBe("r0t2");
  });

  it("never moves to a tile not shown", () => {
    layer(SCREEN, ...rows(2));
    place($("r0t0"), HIDDEN);
    $("r0t1").focus();
    expect(moveFocus("left")).toBe(false);
    expect(focused()).toBe("r0t1");
  });

  it("reads each candidate's box once per press", () => {
    layer(SCREEN, ...rows(3, 3));
    $("r0t0").focus();
    const reads = new Map<string, number>();
    for (const el of document.querySelectorAll("[data-focusable]")) {
      const read = el.getBoundingClientRect;
      el.getBoundingClientRect = () => (reads.set(el.id, (reads.get(el.id) ?? 0) + 1), read());
    }
    expect(moveFocus("down")).toBe(true);
    expect([...reads.entries()].filter(([id]) => id !== "r0t0")).toEqual(
      ["r0t1", "r0t2", "r1t0", "r1t1", "r1t2"].map((id) => [id, 1]),
    );
  });

  it("focuses the layer's data-autofocus when nothing in it has focus", () => {
    layer(SCREEN, ...rows(3));
    $("r0t1").dataset.autofocus = "";
    expect(moveFocus("down")).toBe(true);
    expect(focused()).toBe("r0t1");
  });

  it("focuses the layer's first tile shown when nothing in it has focus and none autofocuses", () => {
    layer(SCREEN, ...rows(3));
    place($("r0t0"), HIDDEN);
    expect(moveFocus("left")).toBe(true);
    expect(focused()).toBe("r0t1");
  });

  it("returns to a row's last focused tile, not the nearest, when focus comes back to it", () => {
    layer(SCREEN, ...rows(4, 4));
    $("r0t0").focus();
    moveFocus("right");
    moveFocus("right");
    expect(focused()).toBe("r0t2");
    moveFocus("down");
    expect(focused()).toBe("r1t2");
    moveFocus("left");
    moveFocus("left");
    expect(focused()).toBe("r1t0");
    expect(moveFocus("up")).toBe(true);
    expect(focused()).toBe("r0t2");
    expect(moveFocus("down")).toBe(true);
    expect(focused()).toBe("r1t0");
  });

  it.each([
    ["removed", (el: HTMLElement) => el.remove()],
    ["hidden", (el: HTMLElement) => place(el, HIDDEN)],
  ])("moves to the nearest tile when a row's last focused one is since %s", (_, gone) => {
    layer(SCREEN, ...rows(4, 4));
    $("r0t2").focus();
    moveFocus("down");
    moveFocus("left");
    moveFocus("left");
    expect(focused()).toBe("r1t0");
    gone($("r0t2"));
    expect(moveFocus("up")).toBe(true);
    expect(focused()).toBe("r0t0");
  });

  it("moves within the last layer shown, passing over a later one hidden", () => {
    const screen = layer(SCREEN, ...rows(2));
    layer(HIDDEN, tile("closed", box(100, 400, 250, 150)));
    expect(activeLayer()).toBe(screen);
    $("r0t0").focus();
    expect(moveFocus("down")).toBe(false);
    expect(moveFocus("right")).toBe(true);
    expect(focused()).toBe("r0t1");
  });

  it("keeps focus within a layer shown over another", () => {
    layer(SCREEN, ...rows(2));
    layer(
      box(0, 600, 1920, 400),
      tile("ok", box(100, 700, 250, 150)),
      tile("cancel", box(400, 700, 250, 150)),
    );
    $("ok").focus();
    expect(moveFocus("up")).toBe(false);
    expect(focused()).toBe("ok");
    expect(moveFocus("right")).toBe(true);
    expect(focused()).toBe("cancel");

    // Focus left behind in the layer underneath moves into the top one.
    $("r0t0").focus();
    expect(moveFocus("right")).toBe(true);
    expect(focused()).toBe("ok");
  });
});
