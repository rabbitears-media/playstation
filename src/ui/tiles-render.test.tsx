import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADULT, FakeServer, KID, testModel } from "../app/test-server";
import { ModelContext } from "./model-context";
import { NavProvider, useNav } from "./nav";
import { FakeIntersectionObserver as Fake } from "./test-intersection";
import { TileGrid, TileRow } from "./tiles";

// Each tile renders one WatchMark, so its renders count the tiles' renders.
const marks = vi.hoisted(() => ({ renders: 0, arts: 0 }));
vi.mock("./watch-mark", async (original) => {
  const m = await original<typeof import("./watch-mark")>();
  return {
    ...m,
    WatchMark: (p: Parameters<typeof m.WatchMark>[0]) => {
      marks.renders++;
      return m.WatchMark(p);
    },
  };
});

beforeEach(() => (marks.renders = 0));
// Each Art reads its image with one useQuery per render.
vi.mock("@tanstack/react-query", async (original) => {
  const m = await original<typeof import("@tanstack/react-query")>();
  return {
    ...m,
    useQuery: ((...args: Parameters<typeof m.useQuery>) => (
      marks.arts++,
      m.useQuery(...args)
    )) as typeof m.useQuery,
  };
});

beforeEach(() => (marks.arts = 0));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tilesOf = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `t${i}`,
    title: `t${i}`,
    line: "",
    art: `/art/${i}`,
  }));

describe("browse tiles", () => {
  it("keep a row's focused tile where another title replaces it", () => {
    const model = testModel(new FakeServer(), "token");
    model.chooseProfile(ADULT);
    const view = (tiles: ReturnType<typeof tilesOf>) => (
      <ModelContext.Provider value={model}>
        <QueryClientProvider client={new QueryClient()}>
          <NavProvider>
            <TileRow title="row" tiles={tiles} />
          </NavProvider>
        </QueryClientProvider>
      </ModelContext.Provider>
    );
    const { rerender } = render(view(tilesOf(3)));
    const tile = document.querySelectorAll<HTMLElement>(".tile")[1];
    act(() => tile.focus());
    rerender(view(tilesOf(3).map((t, i) => (i === 1 ? { ...t, id: "next", title: "next" } : t))));
    expect(document.querySelectorAll(".tile")[1]).toBe(tile);
    expect(document.activeElement).toBe(tile);
    expect(tile.dataset.testid).toBe("tile-next");
  });

  it("do not render again when screens are pushed or held", () => {
    let nav!: ReturnType<typeof useNav>;
    const Spy = () => {
      nav = useNav();
      return null;
    };
    const tiles = [0, 1].map((n) => ({ id: `t${n}`, title: `t${n}`, line: "", step: 0 as const }));
    render(
      <ModelContext.Provider value={testModel(new FakeServer(), "token")}>
        <QueryClientProvider client={new QueryClient()}>
          <NavProvider>
            <TileRow title="row" tiles={tiles} />
            <TileGrid tiles={tiles} />
            <Spy />
          </NavProvider>
        </QueryClientProvider>
      </ModelContext.Provider>,
    );
    expect(marks.renders).toBe(4);
    act(() => nav.push("detail", { id: "x" }));
    let release!: () => void;
    act(() => (release = nav.hold()));
    act(() => release());
    act(() => {
      nav.pop();
    });
    expect(nav.stack).toEqual([]);
    expect(marks.renders).toBe(4);
  });

  it("share one observer per scroll root, and do not render again as the model changes", () => {
    Fake.install();
    const model = testModel(new FakeServer(), "token");
    model.chooseProfile(ADULT);
    const { unmount } = render(
      <ModelContext.Provider value={model}>
        <QueryClientProvider client={new QueryClient()}>
          <NavProvider>
            <div data-scroll>
              <TileGrid tiles={tilesOf(30)} />
            </div>
          </NavProvider>
        </QueryClientProvider>
      </ModelContext.Provider>,
    );
    expect(Fake.live()).toHaveLength(1);
    expect(Fake.live()[0].observed.size).toBe(30);
    const renders = marks.arts;
    expect(renders).toBe(30);
    act(() => model.chooseProfile(KID));
    expect(marks.arts).toBe(renders);
    unmount();
    expect(Fake.live()).toHaveLength(0);
  });

  it("load a row's art only once the row is near its screen's view", async () => {
    Fake.install();
    const server = new FakeServer();
    const model = testModel(server, "token");
    model.chooseProfile(ADULT);
    const { container } = render(
      <ModelContext.Provider value={model}>
        <QueryClientProvider client={new QueryClient()}>
          <NavProvider>
            <div data-scroll>
              <TileRow title="near" tiles={tilesOf(3)} />
              <TileRow title="far" tiles={tilesOf(3).map((t) => ({ ...t, art: `/far/${t.id}` }))} />
            </div>
          </NavProvider>
        </QueryClientProvider>
      </ModelContext.Provider>,
    );
    const [screen, near, far] = [
      container.querySelector("[data-scroll]")!,
      ...container.querySelectorAll("section"),
    ];
    // Only the rows are watched, against the screen, until one is near.
    expect(Fake.live().map((io) => io.options.root)).toEqual([screen]);
    expect([...Fake.live()[0].observed]).toEqual([near, far]);
    act(() => Fake.live()[0].show(near));
    const strip = near.querySelector(".strip")!;
    const tileArts = [...strip.querySelectorAll(".art")];
    expect(Fake.live().map((io) => io.options.root)).toEqual([screen, strip]);
    expect([...Fake.live()[1].observed]).toEqual(tileArts);
    expect(server.keys()).toEqual([]);
    // A tile further along the near row loads when it comes near, a far row's not at all.
    act(() => Fake.live()[1].show(tileArts[2]));
    await waitFor(() => expect(server.keys()).toEqual(["GET /art/2"]));
    expect(far.querySelector(".strip")).not.toBeNull();
    expect(Fake.live().some((io) => io.observed.has(far.querySelector(".art")!))).toBe(false);
  });
});
