// The shell over a fake server: what the screens read as others cover them and pop off them.
import type { Schemas } from "@rabbit-ears/core";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PATIENCE } from "../app/mismatch";
import { ADULT, failure, FakeServer, health, json, none, testModel } from "../app/test-server";
import type { Action, Input } from "../platform/platform";
import { InputProvider } from "./input";
import { ModelContext } from "./model-context";
import { Shell } from "./shell";

const AT = "2026-12-24T00:00:00Z";
const MOVIE = "00000000-0000-4000-8000-000000000001";
const NEXT = "00000000-0000-4000-8000-000000000002";
const [S1, S2] = ["50000000-0000-4000-8000-000000000001", "50000000-0000-4000-8000-000000000002"];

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
function showShell(server: FakeServer, staleTime: number, serverHealth = health) {
  const model = testModel(server, "token", undefined, serverHealth);
  model.chooseProfile(ADULT);
  model.platform.playback = { snapshot: async () => ({}) as never, load: () => () => {} };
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
  return { model, queries, send: (a: Action) => act(() => listener!(a)) };
}

const count = (server: FakeServer, key: string) => server.keys().filter((k) => k === key).length;
const settle = () => act(() => new Promise((r) => setTimeout(r, 20)));

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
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

const TITLES = "GET /items";
const STATES = `GET /profiles/${ADULT}/watch-state`;

const SHOW = "00000000-0000-4000-8000-000000000010";
const SEASON = "00000000-0000-4000-8000-000000000011";
const EPISODE = "00000000-0000-4000-8000-000000000012";
const of = (id: string, kind: Schemas["Item"]["kind"], more: Partial<Schemas["Item"]> = {}) => ({
  ...movie,
  id,
  kind,
  parsedTitle: kind,
  metadata: { provider: "tmdb", status: "matched", title: kind },
  ...more,
});
const show = of(SHOW, "show");
const season = of(SEASON, "season", { parentId: SHOW, seasonNumber: 4 });
const episode = of(EPISODE, "episode", { parentId: SEASON, showId: SHOW, episodeNumber: 1 });
const PROGRESS = `GET /profiles/${ADULT}/show-progress/${SHOW}`;

/** Home continuing a show of one season of one episode. */
function shows() {
  const server = new FakeServer();
  return server
    .on(HOME, { rows: [{ kind: "continue_watching", entries: [{ item: show }] }] })
    .on(LIBRARIES, { items: [] })
    .on(`GET /items/${SHOW}`, show)
    .on(`GET /items/${SEASON}`, season)
    .on(PROGRESS, {
      showId: SHOW,
      seasons: 1,
      episodes: 1,
      unwatched: 1,
      inProgress: false,
      nextEpisodeId: EPISODE,
      seasonProgress: [
        { seasonId: SEASON, episodes: 1, unwatched: 1, inProgress: false, watchStep: 0 },
      ],
    })
    .on(TITLES, () => {
      const kind = server.sent.at(-1)!.query.get("kind");
      return json({ items: kind === "season" ? [season] : kind === "episode" ? [episode] : [] });
    });
}

describe("a page under a page", () => {
  it("is still there for Back, which returns focus to the tile it pushed from", async () => {
    const { send } = showShell(shows(), 0);
    fireEvent.click(await screen.findByText("Details"));
    const tile = await screen.findByTestId(`tile-${SEASON}`);
    tile.focus();
    fireEvent.click(tile);
    await screen.findByTestId("season");
    await send("back");
    expect(screen.getByTestId(`tile-${SEASON}`)).toBe(tile);
    expect(document.activeElement).toBe(tile);
  });

  it("reads nothing while covered, and catches up once shown", async () => {
    const server = shows();
    const { queries, send } = showShell(server, 0);
    fireEvent.click(await screen.findByText("Details"));
    fireEvent.click(await screen.findByTestId(`tile-${SEASON}`));
    await screen.findByTestId("season");
    await settle();
    expect(count(server, PROGRESS)).toBe(1);

    await act(() => queries.invalidateQueries());
    await settle();
    expect(count(server, PROGRESS)).toBe(1);

    await send("back");
    await waitFor(() => expect(count(server, PROGRESS)).toBe(2));
  });
});

/** browsing, with the movie in a movie library. */
const movies = () =>
  browsing()
    .on(LIBRARIES, { items: [{ kind: "movies" }] })
    .on(TITLES, { items: [movie] })
    .on(STATES, { items: [state] });

describe("the Movies tab", () => {
  it("keeps its data the same objects through a read that brings nothing new", async () => {
    const { queries } = showShell(movies(), 30_000);
    fireEvent.click(await screen.findByTestId("tab-movies"));
    await screen.findByTestId(`tile-${MOVIE}`);
    const data = () =>
      queries
        .getQueryCache()
        .findAll()
        .map((q) => q.state.data);
    const before = data();
    await act(() => queries.refetchQueries());
    data().forEach((d, i) => expect(d).toBe(before[i]));
  });

  it("reads its titles and marks again only once they are five minutes old", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const server = movies();
    showShell(server, 30_000);
    const visit = async (minutes: number) => {
      fireEvent.click(screen.getByTestId("tab-home"));
      vi.setSystemTime(Date.now() + minutes * 60_000);
      fireEvent.click(screen.getByTestId("tab-movies"));
      await settle();
      return [count(server, TITLES), count(server, STATES)];
    };
    fireEvent.click(await screen.findByTestId("tab-movies"));
    await screen.findByTestId(`tile-${MOVIE}`);
    expect(await visit(4)).toEqual([1, 1]);
    expect(await visit(2)).toEqual([2, 2]);
  });
});

describe("the Movies tab on a server that filters watch states", () => {
  it("reads only the movies' states", async () => {
    const server = movies();
    showShell(server, 30_000, { ...health, features: ["watch-state-filters"] });
    fireEvent.click(await screen.findByTestId("tab-movies"));
    await screen.findByTestId(`tile-${MOVIE}`);
    const states = server.sent.filter((s) => s.key === STATES);
    expect(states.map((s) => s.query.get("kind"))).toEqual(["movie"]);
  });
});

describe("the tab bar", () => {
  it("takes back focus lost in a tab on that tab, which stays", async () => {
    // Every element has a size, so focus can find it.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 10, 10));
    const { send } = showShell(movies(), 30_000);
    fireEvent.click(await screen.findByTestId("tab-movies"));
    (await screen.findByTestId(`tile-${MOVIE}`)).focus();
    act(() => (document.activeElement as HTMLElement).blur());
    send("down");
    expect(document.activeElement).toBe(screen.getByTestId("tab-movies"));
    expect(screen.getByTestId("library")).toBeTruthy();
  });

  it("keeps the library tabs when the libraries can't be read", async () => {
    showShell(browsing().on(LIBRARIES, failure(500, "internal", "down")), 30_000);
    await waitFor(() => expect(screen.getByTestId("tab-movies")).toBeTruthy());
    expect(screen.getByTestId("tab-tv")).toBeTruthy();
  });
});

describe("Search", () => {
  it("marks its hits from the marks already read, for every query", async () => {
    const server = movies().on("GET /search", {
      movies: [movie],
      shows: [],
      episodes: [],
      people: [],
      artists: [],
      albums: [],
      songs: [],
      channels: [],
      videos: [],
    });
    showShell(server, 30_000);
    const type = (text: string) => {
      for (const c of text) fireEvent.click(document.querySelector(`[data-key="${c}"]`)!);
    };
    fireEvent.click(await screen.findByTestId("tab-search"));
    type("ar");
    await waitFor(() => expect(count(server, "GET /search")).toBe(1));
    await screen.findByTestId(`tile-${MOVIE}`);
    type("r");
    await waitFor(() => expect(count(server, "GET /search")).toBe(2));
    fireEvent.click(screen.getByTestId("tab-movies"));
    await screen.findByTestId(`tile-${MOVIE}`);
    await settle();
    expect(count(server, STATES)).toBe(1);
  });
});

describe("a tab left while it loads", () => {
  it("aborts its reads", async () => {
    const server = browsing()
      .on(LIBRARIES, { items: [{ kind: "movies" }] })
      .on(`GET /profiles/${ADULT}/watch-state`, { items: [] })
      .on("GET /items", () => new Promise<Response>(() => {}));
    const { model } = showShell(server, 0);
    const reads: Request[] = [];
    const fetch = model.platform.fetch!;
    model.platform.fetch = (req) => (reads.push(req), fetch(req));
    fireEvent.click(await screen.findByTestId("tab-movies"));
    await waitFor(() => expect(server.keys()).toContain("GET /items"));
    const listing = reads.find((r) => new URL(r.url).pathname.endsWith("/items"))!;
    expect(listing.signal.aborted).toBe(false);
    fireEvent.click(screen.getByTestId("tab-home"));
    expect(listing.signal.aborted).toBe(true);
  });
});

const down = () => failure(503, "unavailable", "Down.");

/** Reads everything shown again, as a return to the network does. */
const refetch = async (queries: QueryClient) => {
  await act(() => queries.invalidateQueries());
  await settle();
};

describe("a read that fails after the screen loaded", () => {
  it("keeps Home's rows", async () => {
    const server = browsing().on(
      HOME,
      { rows: [{ kind: "continue_watching", entries: [{ item: movie, watchState: state }] }] },
      down(),
    );
    const { queries } = showShell(server, 0);
    await screen.findByText("Details");
    await refetch(queries);
    expect(count(server, HOME)).toBe(2);
    expect(screen.getByText("Details")).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
  });

  it("keeps a library's grid", async () => {
    const server = movies().on(TITLES, { items: [movie] }, down());
    const { queries } = showShell(server, 0);
    fireEvent.click(await screen.findByTestId("tab-movies"));
    await screen.findByTestId(`tile-${MOVIE}`);
    await refetch(queries);
    expect(count(server, TITLES)).toBe(2);
    expect(screen.getByTestId(`tile-${MOVIE}`)).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
  });

  it("keeps Search's results", async () => {
    const server = movies().on(
      "GET /search",
      {
        movies: [movie],
        shows: [],
        episodes: [],
        people: [],
        artists: [],
        albums: [],
        songs: [],
        channels: [],
        videos: [],
      },
      down(),
    );
    const { queries } = showShell(server, 0);
    fireEvent.click(await screen.findByTestId("tab-search"));
    for (const c of "ar") fireEvent.click(document.querySelector(`[data-key="${c}"]`)!);
    await screen.findByTestId(`tile-${MOVIE}`);
    await refetch(queries);
    expect(count(server, "GET /search")).toBe(2);
    expect(screen.getByTestId(`tile-${MOVIE}`)).toBeTruthy();
  });

  it("keeps a page", async () => {
    const server = browsing().on(ITEM, movie, down());
    const { queries } = showShell(server, 0);
    fireEvent.click(await screen.findByText("Details"));
    const page = within(await screen.findByTestId("detail"));
    await page.findByText("Resume");
    await refetch(queries);
    expect(count(server, ITEM)).toBe(2);
    expect(page.getByText("Resume")).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
  });
});

describe("a read that fails as the screen first loads", () => {
  it("shows the error view, and a library's Try again reads only what failed", async () => {
    const server = movies().on(TITLES, down(), { items: [movie] });
    showShell(server, 0);
    fireEvent.click(await screen.findByTestId("tab-movies"));
    fireEvent.click(await screen.findByText("Try again"));
    await screen.findByTestId(`tile-${MOVIE}`);
    expect([count(server, TITLES), count(server, STATES)]).toEqual([2, 1]);
  });
});

const stream = (sessionId: string) =>
  ({
    sessionId,
    mediaFileId: "f0000000-0000-4000-8000-000000000001",
    entry: {
      position: 0,
      verdict: "direct_play",
      videoAction: "copy",
      audioAction: "copy",
      subtitleAction: "none",
      bad: false,
    },
    streamUrl: `/api/v2/streams/${sessionId}/0/file`,
    streamKind: "file",
    positionMs: 0,
    negotiated: { verdict: "direct_play", width: 1920, height: 1080, bitrate: 8_000_000 },
    rungs: [],
    sidecars: [],
  }) satisfies Schemas["PlaybackStream"];

const STARTS = "POST /playback/sessions";

/** An answer held until the returned release is called. */
function held() {
  let release = () => {};
  const answer = () => new Promise<Response>((r) => (release = () => r(none())));
  return { answer, release: () => act(async () => release()) };
}

describe("the player's exit", () => {
  it("reads Home once, after the server has the session's end", async () => {
    const end = held();
    const server = browsing()
      .on(STARTS, json(stream(S1), 201))
      .on(`DELETE /playback/sessions/${S1}`, end.answer);
    const { send } = showShell(server, 30_000);
    fireEvent.click(await screen.findByText("Resume"));
    await waitFor(() => expect(count(server, STARTS)).toBe(1));
    await send("back");
    await waitFor(() => expect(count(server, `DELETE /playback/sessions/${S1}`)).toBe(1));
    await settle();
    expect(count(server, HOME)).toBe(1);

    await end.release();
    await waitFor(() => expect(count(server, HOME)).toBe(2));
    await settle();
    expect([count(server, HOME), count(server, LIBRARIES)]).toEqual([2, 1]);
  });

  it("reads Home after PATIENCE when the server is slow to end the session, and holds again for the next", async () => {
    const slow = held();
    const server = browsing()
      .on(STARTS, json(stream(S1), 201), json(stream(S2), 201))
      .on(`DELETE /playback/sessions/${S1}`, slow.answer)
      .on(`DELETE /playback/sessions/${S2}`, () => new Promise<Response>(() => {}));
    const { send } = showShell(server, 30_000);
    fireEvent.click(await screen.findByText("Resume"));
    await waitFor(() => expect(count(server, STARTS)).toBe(1));
    vi.useFakeTimers();
    await send("back");
    await vi.advanceTimersByTimeAsync(PATIENCE - 1);
    expect(count(server, HOME)).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    vi.useRealTimers();
    await waitFor(() => expect(count(server, HOME)).toBe(2));

    await slow.release();
    fireEvent.click(await screen.findByText("Resume"));
    await waitFor(() => expect(count(server, STARTS)).toBe(2));
    await send("back");
    await settle();
    expect(count(server, HOME)).toBe(2);
  });

  it("reads nothing below as Up next plays on", async () => {
    const end = held();
    const server = browsing()
      .on(STARTS, json(stream(S1), 201), json(stream(S2), 201))
      .on(`DELETE /playback/sessions/${S1}`, none())
      .on(`DELETE /playback/sessions/${S2}`, end.answer)
      .on(`GET /profiles/${ADULT}/up-next/${MOVIE}`, { itemId: NEXT, kind: "movie", title: "T2" });
    const { send } = showShell(server, 30_000);
    fireEvent.click(await screen.findByText("Resume"));
    await waitFor(() => expect(count(server, STARTS)).toBe(1));
    const video = screen.getByTestId("player").querySelector("video")!;
    Object.defineProperty(video, "duration", { value: 1500, configurable: true });
    act(() => void video.dispatchEvent(new Event("ended")));
    await screen.findByText("Next up: T2");
    await send("playPause");
    await waitFor(() => expect(count(server, STARTS)).toBe(2));
    await settle();
    expect([count(server, HOME), count(server, LIBRARIES)]).toEqual([1, 1]);

    await send("back");
    await settle();
    expect(count(server, HOME)).toBe(1);
    await end.release();
    await waitFor(() => expect(count(server, HOME)).toBe(2));
    await settle();
    expect([count(server, HOME), count(server, LIBRARIES)]).toEqual([2, 1]);
  });
});
