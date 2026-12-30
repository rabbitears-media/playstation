import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeServer, testModel } from "../app/test-server";
import { ModelContext } from "./model-context";
import { NavProvider, useNav } from "./nav";
import { TileGrid, TileRow } from "./tiles";

// Each tile renders one WatchMark, so its renders count the tiles' renders.
const marks = vi.hoisted(() => ({ renders: 0 }));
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

afterEach(cleanup);

describe("browse tiles", () => {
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
});
