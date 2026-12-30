// The shell over a fake server: what the screens read as others cover them and pop off them.
import type { Schemas } from "@rabbit-ears/core";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ADULT, FakeServer, testModel } from "../app/test-server";
import type { Action, Input } from "../platform/platform";
import { InputProvider } from "./input";
import { ModelContext } from "./model-context";
import { Shell } from "./shell";

const AT = "2026-12-24T00:00:00Z";
const MOVIE = "00000000-0000-4000-8000-000000000001";

const movie: Schemas["Item"] = {
  id: MOVIE,
  kind: "movie",
  libraryId: "00000000-0000-4000-8000-0000000000ff",
  parsedTitle: "Arrival",
  metadata: { provider: "tmdb", status: "matched", title: "Arrival", runtimeMinutes: 100 },
  addedAt: AT,
  createdAt: AT,
  modifiedAt: AT,
};
const state = { itemId: MOVIE, positionMs: 60_000, watched: false, playCount: 0, changedAt: AT };

const HOME = `GET /profiles/${ADULT}/home`;
const LIBRARIES = "GET /libraries";
const ITEM = `GET /items/${MOVIE}`;

/** A server whose Home continues the movie, in a household with no libraries. */
const browsing = () =>
  new FakeServer()
    .on(HOME, {
      rows: [{ kind: "continue_watching", entries: [{ item: movie, watchState: state }] }],
    })
    .on(LIBRARIES, { items: [] })
    .on(ITEM, movie)
    .on(`GET /profiles/${ADULT}/watch-state/${MOVIE}`, state);

/** The shell browsing as the adult; queries go stale after staleTime, as the app's do. */
function showShell(server: FakeServer, staleTime: number) {
  const model = testModel(server, "token");
  model.chooseProfile(ADULT);
  let listener: ((a: Action) => void) | undefined;
  const input: Input = { listen: (fn) => ((listener = fn), () => {}) };
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime } } });
  render(
    <ModelContext.Provider value={model}>
      <QueryClientProvider client={queries}>
        <InputProvider input={input} back={() => {}}>
          <Shell />
        </InputProvider>
      </QueryClientProvider>
    </ModelContext.Provider>,
  );
  return { queries, send: (a: Action) => act(() => listener!(a)) };
}

const count = (server: FakeServer, key: string) => server.keys().filter((k) => k === key).length;
const settle = () => act(() => new Promise((r) => setTimeout(r, 20)));

afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
});

describe("the browse layer under a pushed screen", () => {
  it("reads nothing on focus or invalidation while covered, and catches up once shown", async () => {
    const server = browsing();
    const { queries, send } = showShell(server, 0);
    fireEvent.click(await screen.findByText("Details"));
    await waitFor(() => expect(count(server, ITEM)).toBe(1));
    await settle();
    expect([count(server, HOME), count(server, LIBRARIES)]).toEqual([1, 1]);

    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await settle();
    await act(() => queries.invalidateQueries());
    await settle();
    expect([count(server, HOME), count(server, LIBRARIES)]).toEqual([1, 1]);
    // The page on top reads as before.
    expect(count(server, ITEM)).toBe(3);

    await send("back");
    await waitFor(() => expect(count(server, HOME)).toBe(2));
    await settle();
    expect([count(server, HOME), count(server, LIBRARIES)]).toEqual([2, 2]);
  });
});
