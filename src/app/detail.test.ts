import { createApi, type Schemas } from "@rabbit-ears/core";
import { replaceEqualDeep } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  onward,
  pagePlay,
  pagePlayer,
  readDetail,
  readSeason,
  seasonPlay,
  seasonTiles,
} from "./detail";
import { DEFAULT_EDITION, playFor, type PlayIntent } from "./play-key";
import { search } from "./search";

const P = "00000000-0000-4000-8000-0000000000aa";
const AT = "2026-12-24T00:00:00Z";
const LIB = "00000000-0000-4000-8000-0000000000ff";
const MOVIE = "00000000-0000-4000-8000-000000000001";
const SHOW = "00000000-0000-4000-8000-000000000002";
const SEASON = "00000000-0000-4000-8000-000000000003";
const [E1, E2, E3] = [11, 12, 13].map((n) => `00000000-0000-4000-8000-0000000000${n}`);

type Item = Schemas["Item"];
type WatchState = Schemas["WatchState"];

const item = (id: string, kind: Schemas["ItemKind"], more: Partial<Item> = {}): Item => ({
  id,
  kind,
  libraryId: LIB,
  parsedTitle: id,
  addedAt: AT,
  createdAt: AT,
  modifiedAt: AT,
  ...more,
});

const state = (itemId: string, positionMs: number, watched = false): WatchState => ({
  itemId,
  positionMs,
  watched,
  playCount: watched ? 1 : 0,
  changedAt: AT,
  lastPlayedAt: AT,
});

const show = item(SHOW, "show");
const season = item(SEASON, "season", {
  seasonNumber: 1,
  parentId: SHOW,
  showId: SHOW,
  firstEpisodeYear: 2019,
});
const episodes = [E1, E2, E3].map((id, n) =>
  item(id, "episode", { seasonNumber: 1, episodeNumber: n + 1, parentId: SEASON, showId: SHOW }),
);
const items = new Map([item(MOVIE, "movie"), show, season, ...episodes].map((i) => [i.id, i]));

/** What the server was asked for, by path, in order. */
const asked: string[] = [];
/** Answers held until their promise settles, by path. */
const holding = new Map<string, Promise<void>>();
const statesAsked = () => asked.filter((p) => p.includes("/watch-state"));
afterEach(() => holding.clear());

/**
 * A viewer whose server holds a movie and a show of one season of three episodes, the profile's
 * watch states, and the show's progress naming next.
 */
function viewer(states: WatchState[], next?: string) {
  const progress = {
    showId: SHOW,
    seasons: 1,
    episodes: 3,
    unwatched: 3 - states.filter((w) => w.watched).length,
    inProgress: states.some((w) => w.positionMs > 0),
    nextEpisodeId: next,
    seasonProgress: [
      {
        seasonId: SEASON,
        episodes: 3,
        unwatched: 3 - states.filter((w) => w.watched).length,
        inProgress: states.some((w) => w.positionMs > 0),
        watchStep: 0,
      },
    ],
  };
  const answer = (path: string, q: URLSearchParams): unknown => {
    const own = path.match(/^\/items\/(.+)$/);
    if (own) return items.get(own[1]);
    if (path === "/items")
      return {
        items:
          q.get("kind") === "season" && q.get("parentId") === SHOW
            ? [season]
            : q.get("kind") === "episode" && q.get("parentId") === SEASON
              ? episodes
              : [],
      };
    const one = path.match(/\/watch-state\/(.+)$/);
    if (one) return states.find((w) => w.itemId === one[1]);
    if (path.endsWith("/watch-state")) return { items: states };
    if (path.endsWith(`/show-progress/${SHOW}`)) return progress;
    if (path.endsWith("/show-progress")) return { items: [progress] };
    if (path === "/search")
      return {
        movies: [],
        shows: [show],
        episodes: [],
        people: [],
        artists: [],
        albums: [],
        songs: [],
        channels: [],
        videos: [],
      };
    return undefined;
  };
  const fetch = async (req: Request) => {
    const url = new URL(req.url);
    const path = url.pathname.replace("/api/v2", "");
    asked.push(path);
    await holding.get(path);
    const body = answer(path, url.searchParams);
    return new Response(JSON.stringify(body ?? { error: "not found" }), {
      status: body === undefined ? 404 : 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { api: createApi({ baseUrl: "http://server/api/v2", fetch }), profile: { id: P } };
}

type Ctx = ReturnType<typeof viewer>;

/** What OK on the page's Play/Resume plays. */
async function pageIntent(ctx: Ctx, kind: string, id: string) {
  if (kind === "season") {
    const page = await readSeason(ctx, id);
    return page && seasonPlay(page)?.intent;
  }
  const page = await readDetail(ctx, id);
  return page && pagePlay(page)?.intent;
}

const cases: {
  name: string;
  kind: string;
  id: string;
  states: WatchState[];
  next?: string;
  plays: PlayIntent;
}[] = [
  {
    name: "a movie partly watched resumes",
    kind: "movie",
    id: MOVIE,
    states: [state(MOVIE, 60_000)],
    plays: { id: MOVIE, from: "resume", edition: DEFAULT_EDITION },
  },
  {
    name: "a movie not started starts",
    kind: "movie",
    id: MOVIE,
    states: [],
    plays: { id: MOVIE, from: "start" },
  },
  {
    name: "an episode partly watched resumes",
    kind: "episode",
    id: E2,
    states: [state(E2, 5_000)],
    plays: { id: E2, from: "resume", edition: DEFAULT_EDITION },
  },
  {
    name: "an episode watched starts again",
    kind: "episode",
    id: E2,
    states: [state(E2, 0, true)],
    plays: { id: E2, from: "start" },
  },
  {
    name: "a show resumes the episode its progress names",
    kind: "show",
    id: SHOW,
    states: [state(E1, 0, true), state(E2, 30_000)],
    next: E2,
    plays: { id: E2, from: "resume", edition: DEFAULT_EDITION },
  },
  {
    name: "a show starts the episode its progress names",
    kind: "show",
    id: SHOW,
    states: [state(E1, 0, true), state(E2, 0, true)],
    next: E3,
    plays: { id: E3, from: "start" },
  },
  {
    name: "a show its progress names nothing of starts its first episode",
    kind: "show",
    id: SHOW,
    states: [state(E1, 0, true), state(E2, 0, true), state(E3, 0, true)],
    plays: { id: E1, from: "start" },
  },
  {
    name: "a season starts the episode after the latest watched",
    kind: "season",
    id: SEASON,
    states: [state(E1, 0, true)],
    plays: { id: E2, from: "start" },
  },
  {
    name: "a season resumes its episode in progress",
    kind: "season",
    id: SEASON,
    states: [state(E1, 0, true), state(E3, 20_000)],
    plays: { id: E3, from: "resume", edition: DEFAULT_EDITION },
  },
];

describe("the Play key and the page's Play/Resume", () => {
  it.each(cases)("play the same: $name", async (c) => {
    const key = await playFor(viewer(c.states, c.next), { id: c.id, kind: c.kind });
    const page = await pageIntent(viewer(c.states, c.next), c.kind, c.id);
    expect(key).toEqual(c.plays);
    expect(page).toEqual(c.plays);
  });
});

describe("a page opened from Search", () => {
  it("passes alone on from a show to its season to an episode, whose Play plays alone", async () => {
    const ctx = viewer([state(E1, 0, true)], E2);
    const [tv] = await search(ctx, "show");
    const showParams = tv.tiles[0].open!.params;
    expect(showParams).toEqual({ id: SHOW, alone: "1" });

    const showPage = await readDetail(ctx, showParams.id);
    if (showPage?.kind !== "show") throw new Error("not a show's page");
    const [seasonTile] = seasonTiles(showPage, showParams);
    expect(seasonTile.open).toEqual({ name: "season", params: { id: SEASON, alone: "1" } });
    expect(seasonTile.alone).toBe(true);
    expect(pagePlayer(pagePlay(showPage)!.intent, showParams)).toEqual({
      id: E2,
      from: "start",
      alone: "1",
    });

    const episodeParams = onward(seasonTile.open!.params, E2);
    expect(episodeParams).toEqual({ id: E2, alone: "1" });
    const episodePage = await readDetail(ctx, episodeParams.id);
    expect(pagePlayer(pagePlay(episodePage!)!.intent, episodeParams)).toEqual({
      id: E2,
      from: "start",
      alone: "1",
    });
  });

  it("is not alone when not opened from Search", async () => {
    const showPage = await readDetail(viewer([]), SHOW);
    if (showPage?.kind !== "show") throw new Error("not a show's page");
    const [seasonTile] = seasonTiles(showPage, { id: SHOW });
    expect(seasonTile.open?.params).toEqual({ id: SEASON });
    expect(seasonTile.alone).toBe(false);
    expect(onward({ id: SEASON }, E1)).toEqual({ id: E1 });
  });
});

describe("a page opened from Home's entry of a playlist or collection", () => {
  const PLAYLIST = "00000000-0000-4000-8000-0000000000b1";
  const COLLECTION = "00000000-0000-4000-8000-0000000000b2";

  it("plays its own title in the playlist row it was opened in", async () => {
    const page = await readDetail(viewer([state(MOVIE, 60_000)]), MOVIE);
    const params = { id: MOVIE, playlist: PLAYLIST, n: "3" };
    expect(pagePlayer(pagePlay(page!)!.intent, params)).toEqual({
      id: MOVIE,
      from: "resume",
      edition: DEFAULT_EDITION,
      playlist: PLAYLIST,
      n: "3",
    });
  });

  it("plays its own title in the collection it was opened in, unless alone", async () => {
    const page = await readDetail(viewer([]), MOVIE);
    const intent = pagePlay(page!)!.intent;
    expect(pagePlayer(intent, { id: MOVIE, collection: COLLECTION })).toEqual({
      id: MOVIE,
      from: "start",
      collection: COLLECTION,
    });
    expect(pagePlayer(intent, { id: MOVIE, collection: COLLECTION, alone: "1" })).toEqual({
      id: MOVIE,
      from: "start",
      alone: "1",
    });
  });

  it("plays another title, as a show's next episode, outside it", async () => {
    const page = await readDetail(viewer([state(E1, 0, true)], E2), SHOW);
    expect(pagePlayer(pagePlay(page!)!.intent, { id: SHOW, collection: COLLECTION })).toEqual({
      id: E2,
      from: "start",
    });
  });
});

describe("a show's page", () => {
  it("reads only the state of the episode its Play plays: the one its progress names", async () => {
    asked.length = 0;
    const page = await readDetail(viewer([state(E1, 0, true), state(E2, 30_000)], E2), SHOW);
    expect(statesAsked()).toEqual([`/profiles/${P}/watch-state/${E2}`]);
    expect(pagePlay(page!)?.intent).toEqual({ id: E2, from: "resume", edition: DEFAULT_EDITION });
  });

  it("reads only the first episode's state when its progress names none", async () => {
    asked.length = 0;
    const page = await readDetail(viewer([state(E1, 0, true)]), SHOW);
    expect(statesAsked()).toEqual([`/profiles/${P}/watch-state/${E1}`]);
    expect(pagePlay(page!)?.intent).toEqual({ id: E1, from: "start" });
  });

  it("lists only its seasons while its progress names the episode Play plays", async () => {
    asked.length = 0;
    await readDetail(viewer([state(E1, 0, true)], E2), SHOW);
    expect(asked.filter((p) => p === "/items")).toHaveLength(1);
  });

  it("counts a season's episodes by its progress and takes its year from the season", async () => {
    const page = await readDetail(viewer([]), SHOW);
    if (page?.kind !== "show") throw new Error("not a show's page");
    expect(seasonTiles(page, { id: SHOW })[0].line).toBe("3 episodes · 2019");
  });
});

describe("an episode's page", () => {
  it("reads its show alongside its season, by the episode's own showId", async () => {
    asked.length = 0;
    let answer = () => {};
    holding.set(`/items/${SEASON}`, new Promise((r) => (answer = r)));
    const reading = readDetail(viewer([]), E2);
    await vi.waitFor(() => expect(asked).toContain(`/items/${SHOW}`));
    answer();
    expect(await reading).toMatchObject({ season: { id: SEASON }, show: { id: SHOW } });
  });
});

describe("a page read again unchanged", () => {
  it("is the same objects once shared, as a query keeps what did not change", async () => {
    const ctx = viewer([state(E1, 0, true), state(E2, 30_000)], E2);
    for (const read of [() => readDetail(ctx, SHOW), () => readSeason(ctx, SEASON)]) {
      const first = await read();
      expect(replaceEqualDeep(first, await read())).toBe(first);
    }
  });
});
