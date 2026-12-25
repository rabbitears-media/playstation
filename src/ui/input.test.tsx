import { act, cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Action, Input } from "../platform/platform";
import { InputProvider, setPlayKey, useAction } from "./input";

/** An Input whose actions the test sends with emit. */
function fakeInput() {
  let listener: ((a: Action) => void) | undefined;
  const input: Input = {
    listen(fn) {
      listener = fn;
      return () => {
        listener = undefined;
      };
    },
  };
  const emit = (a: Action) => {
    const fn = listener;
    if (!fn) throw new Error("nothing listens");
    act(() => fn(a));
  };
  return { input, emit, listening: () => listener !== undefined };
}

// jsdom lays nothing out: a focusable needs a box to count as shown.
function button(id: string, left = 0) {
  const el = document.createElement("button");
  el.id = id;
  el.dataset.focusable = "";
  const rect = { left, right: left + 250, top: 100, bottom: 250, x: left, y: 100 };
  el.getBoundingClientRect = () => ({ ...rect, width: 250, height: 150, toJSON: () => rect });
  return el;
}

const focused = () => document.activeElement?.id;

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

function Handler({
  name,
  log,
  take,
}: {
  name: string;
  log: string[];
  take?: (a: Action) => boolean;
}) {
  useAction((a) => {
    log.push(`${name} ${a}`);
    return take?.(a);
  });
  return null;
}

/** Two tiles side by side, the left one focused, under an InputProvider. */
function setup() {
  document.body.append(button("left", 100), button("right", 400));
  document.getElementById("left")!.focus();
  const { input, emit, listening } = fakeInput();
  const back = vi.fn();
  const ui = (children: ReactNode) => (
    <InputProvider input={input} back={back}>
      {children}
    </InputProvider>
  );
  return { emit, listening, back, ui };
}

describe("useAction", () => {
  it("offers an action to the newest handler first, which takes it from the rest", () => {
    const { emit, back, ui } = setup();
    const log: string[] = [];
    const { rerender } = render(ui([<Handler key="old" name="old" log={log} />]));
    // Mounted later though placed first.
    rerender(
      ui([
        <Handler key="new" name="new" log={log} take={() => true} />,
        <Handler key="old" name="old" log={log} />,
      ]),
    );
    emit("right");
    emit("back");
    expect(log).toEqual(["new right", "new back"]);
    expect(focused()).toBe("left");
    expect(back).not.toHaveBeenCalled();
  });

  it("passes an action no handler takes to each older one, then the default", () => {
    const { emit, back, ui } = setup();
    const log: string[] = [];
    render(
      ui([
        <Handler key="old" name="old" log={log} />,
        <Handler key="new" name="new" log={log} take={() => false} />,
      ]),
    );
    emit("right");
    expect(log).toEqual(["new right", "old right"]);
    expect(focused()).toBe("right");
    emit("back");
    expect(back).toHaveBeenCalledOnce();
  });

  it("keeps the default from an action an older handler takes", () => {
    const { emit, ui } = setup();
    const log: string[] = [];
    render(
      ui([
        <Handler key="old" name="old" log={log} take={(a) => a === "right"} />,
        <Handler key="new" name="new" log={log} take={() => false} />,
      ]),
    );
    emit("right");
    expect(log).toEqual(["new right", "old right"]);
    expect(focused()).toBe("left");
  });

  it("stops offering actions to a handler once it unmounts", () => {
    const { emit, listening, ui } = setup();
    const log: string[] = [];
    const { rerender, unmount } = render(
      ui([
        <Handler key="old" name="old" log={log} />,
        <Handler key="new" name="new" log={log} take={() => true} />,
      ]),
    );
    rerender(ui([<Handler key="old" name="old" log={log} />, null]));
    emit("right");
    expect(log).toEqual(["old right"]);
    expect(focused()).toBe("right");
    unmount();
    expect(listening()).toBe(false);
  });
});

describe("the default", () => {
  it("clicks the focused element on select", () => {
    const { emit, ui } = setup();
    const click = vi.fn();
    document.getElementById("right")!.addEventListener("click", click);
    document.getElementById("right")!.focus();
    render(ui(null));
    emit("select");
    expect(click).toHaveBeenCalledOnce();
  });

  it("focuses the first element on select when nothing has focus, clicking nothing", () => {
    const { emit, ui } = setup();
    const click = vi.fn();
    document.getElementById("left")!.addEventListener("click", click);
    (document.activeElement as HTMLElement).blur();
    render(ui(null));
    emit("select");
    expect(focused()).toBe("left");
    expect(click).not.toHaveBeenCalled();
  });
});

describe("the Play key", () => {
  /**
   * A row holding a card holding a button, and a button of the row's own; a tile apart. The row and
   * the card register Play keys that log their names.
   */
  function playSetup() {
    const log: string[] = [];
    const row = document.createElement("div");
    const card = document.createElement("div");
    card.append(button("inCard"));
    row.append(card, button("inRow"));
    document.body.append(row, button("tile"), button("apart"));
    setPlayKey(row, () => log.push("row"));
    setPlayKey(card, () => log.push("card"));
    const { input, emit } = fakeInput();
    render(
      <InputProvider input={input} back={() => {}}>
        {null}
      </InputProvider>,
    );
    const press = (id: string) => {
      document.getElementById(id)!.focus();
      emit("playPause");
    };
    return { log, card, press };
  }

  it("runs what the focused tile registered", () => {
    const { log, press } = playSetup();
    setPlayKey(document.getElementById("tile"), () => log.push("tile"));
    press("tile");
    expect(log).toEqual(["tile"]);
  });

  it("runs the nearest ancestor's registration when focus is inside it", () => {
    const { log, press } = playSetup();
    press("inCard");
    press("inRow");
    expect(log).toEqual(["card", "row"]);
  });

  it("runs nothing once cleared, passing to a farther ancestor's registration", () => {
    const { log, card, press } = playSetup();
    const tile = document.getElementById("tile");
    setPlayKey(tile, () => log.push("tile"));
    setPlayKey(tile, undefined);
    setPlayKey(card, undefined);
    press("tile");
    press("inCard");
    expect(log).toEqual(["row"]);
  });

  it("runs nothing when nothing focused or above it registered", () => {
    const { log, press } = playSetup();
    press("apart");
    expect(log).toEqual([]);
  });
});
