import type { Schemas } from "@rabbit-ears/core";
import { SEARCH_DEBOUNCE_MS } from "@rabbit-ears/core/copy";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADULT, FakeServer, health, testModel } from "../../app/test-server";
import { ModelContext } from "../model-context";
import { NavProvider } from "../nav";
import { Search } from "./search";

// Search reads the model's state once per render of its own.
const reads = vi.hoisted(() => ({ n: 0 }));
vi.mock("../model-context", async (original) => {
  const m = await original<typeof import("../model-context")>();
  return {
    ...m,
    useModelState: () => (reads.n++, m.useModelState()),
  };
});

const AT = "2026-12-24T00:00:00Z";
const MOVIE = "00000000-0000-4000-8000-000000000001";
const movie: Schemas["Item"] = {
  id: MOVIE,
  kind: "movie",
  libraryId: "00000000-0000-4000-8000-0000000000ff",
  parsedTitle: "Arrival",
  addedAt: AT,
  createdAt: AT,
  modifiedAt: AT,
};

function show(serverHealth = health) {
  const server = new FakeServer()
    .on("GET /search", {
      movies: [movie],
      shows: [],
      episodes: [],
      people: [],
      artists: [],
      albums: [],
      songs: [],
      channels: [],
      videos: [],
    })
    .on(`GET /profiles/${ADULT}/watch-state`, { items: [] });
  const model = testModel(server, "token", undefined, serverHealth);
  model.chooseProfile(ADULT);
  render(
    <ModelContext.Provider value={model}>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <NavProvider>
          <Search params={{}} />
        </NavProvider>
      </QueryClientProvider>
    </ModelContext.Provider>,
  );
  return server;
}

const type = (text: string) => {
  for (const c of text) fireEvent.click(document.querySelector(`[data-key="${c}"]`)!);
};
const settle = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));

afterEach(cleanup);

describe("Search", () => {
  it("renders only its entry as text is typed, then asks once typing pauses", async () => {
    const server = show();
    type("a");
    const renders = reads.n;
    type("rr");
    expect(screen.getByText("arr")).toBeTruthy();
    expect(reads.n).toBe(renders);
    expect(server.keys()).not.toContain("GET /search");
    await settle(SEARCH_DEBOUNCE_MS + 100);
    expect(await screen.findByTestId(`tile-${MOVIE}`)).toBeTruthy();
    expect(server.keys().filter((k) => k === "GET /search")).toHaveLength(1);
  });

  it("reads only its hits' states from a server that filters them", async () => {
    const server = show({ ...health, features: ["watch-state-filters"] });
    type("a");
    await settle(SEARCH_DEBOUNCE_MS + 100);
    await screen.findByTestId(`tile-${MOVIE}`);
    const states = server.sent.filter((s) => s.key === `GET /profiles/${ADULT}/watch-state`);
    expect(states.map((s) => s.query.getAll("itemIds"))).toEqual([[MOVIE]]);
  });
});
