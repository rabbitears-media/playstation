import { createApi, type Schemas } from "@rabbit-ears/core";
import { describe, expect, it } from "vitest";
import { DEFAULT_EDITION, playerParams, playFor } from "./play-key";

const P = "00000000-0000-4000-8000-0000000000aa";
const AT = "2026-12-24T00:00:00Z";

type Answer = unknown | ((q: URLSearchParams) => unknown);

/**
 * A viewer whose server answers each "GET /path" from routes as JSON, an answer that is a function
 * by the query, else 404; the requests made land in asked.
 */
function viewer(routes: Record<string, Answer>) {
  const asked: string[] = [];
  const fetch = async (req: Request) => {
    const url = new URL(req.url);
    const key = `${req.method} ${url.pathname.replace("/api/v2", "")}`;
    asked.push(key + url.search);
    const answer = routes[key];
    const body = typeof answer === "function" ? answer(url.searchParams) : answer;
    return new Response(JSON.stringify(body ?? { error: "not found" }), {
      status: body === undefined ? 404 : 200,
      headers: { "content-type": "application/json" },
    });
  };
  return {
    ctx: { api: createApi({ baseUrl: "http://server/api/v2", fetch }), profile: { id: P } },
    asked,
  };
}

const state = (
  itemId: string,
  positionMs: number,
  watched = false,
  lastPlayedAt = AT,
  editionId?: string,
) =>
  ({
    itemId,
    positionMs,
    editionId,
    watched,
    playCount: watched ? 1 : 0,
    changedAt: AT,
    lastPlayedAt,
  }) satisfies Schemas["WatchState"];

const item = (id: string, kind: Schemas["ItemKind"], more: Partial<Schemas["Item"]> = {}) =>
  ({
    id,
    kind,
    libraryId: "00000000-0000-4000-8000-0000000000ff",
    parsedTitle: id,
    addedAt: AT,
    createdAt: AT,
    modifiedAt: AT,
    ...more,
  }) satisfies Schemas["Item"];

const MOVIE = "00000000-0000-4000-8000-000000000001";
const SHOW = "00000000-0000-4000-8000-000000000002";
const SEASON = "00000000-0000-4000-8000-000000000003";
const E1 = "00000000-0000-4000-8000-000000000011";
const E2 = "00000000-0000-4000-8000-000000000012";
const E3 = "00000000-0000-4000-8000-000000000013";

describe("playFor", () => {
  it("resumes a movie partly watched", async () => {
    const { ctx } = viewer({ [`GET /profiles/${P}/watch-state/${MOVIE}`]: state(MOVIE, 60_000) });
    expect(await playFor(ctx, { id: MOVIE, kind: "movie" })).toEqual({
      id: MOVIE,
      from: "resume",
      edition: DEFAULT_EDITION,
    });
  });

  it("starts a movie with no watch state, or watched with no position", async () => {
    expect(await playFor(viewer({}).ctx, { id: MOVIE, kind: "movie" })).toEqual({
      id: MOVIE,
      from: "start",
    });
    const { ctx } = viewer({ [`GET /profiles/${P}/watch-state/${MOVIE}`]: state(MOVIE, 0, true) });
    expect(await playFor(ctx, { id: MOVIE, kind: "movie" })).toEqual({ id: MOVIE, from: "start" });
  });

  it("resumes in the edition the watch state names, with no second read", async () => {
    const ED = "e1000000-0000-4000-8000-000000000002";
    const { ctx, asked } = viewer({
      [`GET /profiles/${P}/watch-state/${MOVIE}`]: state(MOVIE, 60_000, false, AT, ED),
    });
    const intent = await playFor(ctx, { id: MOVIE, kind: "movie" });
    expect(intent).toEqual({ id: MOVIE, from: "resume", edition: ED });
    expect(playerParams(intent!)).toEqual({ id: MOVIE, from: "resume", edition: ED });
    expect(asked).toHaveLength(1);
  });

  it("resumes an episode partly watched", async () => {
    const { ctx } = viewer({ [`GET /profiles/${P}/watch-state/${E2}`]: state(E2, 5_000) });
    expect(await playFor(ctx, { id: E2, kind: "episode" })).toEqual({
      id: E2,
      from: "resume",
      edition: DEFAULT_EDITION,
    });
  });

  it("plays a show's next episode as its progress names it, resuming it when started", async () => {
    const progress = { showId: SHOW, seasons: 1, episodes: 3, unwatched: 2, inProgress: true };
    const { ctx, asked } = viewer({
      [`GET /profiles/${P}/show-progress/${SHOW}`]: { ...progress, nextEpisodeId: E2 },
      [`GET /profiles/${P}/watch-state/${E2}`]: state(E2, 90_000),
    });
    expect(await playFor(ctx, { id: SHOW, kind: "show" })).toEqual({
      id: E2,
      from: "resume",
      edition: DEFAULT_EDITION,
    });
    expect(asked).not.toContainEqual(expect.stringContaining("/items"));

    const fresh = viewer({
      [`GET /profiles/${P}/show-progress/${SHOW}`]: { ...progress, nextEpisodeId: E3 },
    });
    expect(await playFor(fresh.ctx, { id: SHOW, kind: "show" })).toEqual({ id: E3, from: "start" });
  });

  it("plays a show's first episode, specials last, when its progress names none", async () => {
    const specials = "00000000-0000-4000-8000-000000000004";
    const { ctx } = viewer({
      [`GET /profiles/${P}/show-progress/${SHOW}`]: {
        showId: SHOW,
        seasons: 2,
        episodes: 2,
        unwatched: 0,
        inProgress: false,
      },
      // Seasons and episodes come from the one listing, told apart by its query.
      "GET /items": (q: URLSearchParams) => ({
        items:
          q.get("kind") === "season"
            ? [
                item(specials, "season", { seasonNumber: 0 }),
                item(SEASON, "season", { seasonNumber: 1 }),
              ]
            : q.get("parentId") === SEASON
              ? [item(E1, "episode", { seasonNumber: 1, episodeNumber: 1 })]
              : [item(E3, "episode", { seasonNumber: 0, episodeNumber: 1 })],
      }),
    });
    expect(await playFor(ctx, { id: SHOW, kind: "show" })).toEqual({ id: E1, from: "start" });
  });

  it("plays a season's episode right after the latest watched one", async () => {
    const eps = [E1, E2, E3].map((id, n) =>
      item(id, "episode", { seasonNumber: 1, episodeNumber: n + 1, parentId: SEASON }),
    );
    const { ctx, asked } = viewer({
      "GET /items": { items: eps },
      [`GET /profiles/${P}/watch-state`]: { items: [state(E1, 0, true)] },
    });
    expect(await playFor(ctx, { id: SEASON, kind: "season" })).toEqual({ id: E2, from: "start" });
    expect(asked).toContainEqual(expect.stringContaining(`parentId=${SEASON}`));
  });

  it("resumes a season's episode in progress", async () => {
    const eps = [E1, E2].map((id, n) =>
      item(id, "episode", { seasonNumber: 1, episodeNumber: n + 1, parentId: SEASON }),
    );
    const { ctx } = viewer({
      "GET /items": { items: eps },
      [`GET /profiles/${P}/watch-state`]: { items: [state(E1, 0, true), state(E2, 30_000)] },
    });
    expect(await playFor(ctx, { id: SEASON, kind: "season" })).toEqual({
      id: E2,
      from: "resume",
      edition: DEFAULT_EDITION,
    });
  });

  it("plays nothing of a kind Play does not take", async () => {
    expect(await playFor(viewer({}).ctx, { id: MOVIE, kind: "station" })).toBeUndefined();
  });
});

describe("a title in a playlist or collection", () => {
  it("plays there, resuming it when started", async () => {
    const { ctx } = viewer({ [`GET /profiles/${P}/watch-state/${MOVIE}`]: state(MOVIE, 60_000) });
    const intent = await playFor(ctx, { id: MOVIE, kind: "movie", in: { playlist: SHOW, n: 4 } });
    expect(intent).toEqual({
      id: MOVIE,
      from: "resume",
      edition: DEFAULT_EDITION,
      in: { playlist: SHOW, n: 4 },
    });
    expect(playerParams(intent!)).toEqual({
      id: MOVIE,
      from: "resume",
      edition: DEFAULT_EDITION,
      playlist: SHOW,
      n: "4",
    });
  });

  it("names the collection to the player", async () => {
    const intent = await playFor(viewer({}).ctx, {
      id: MOVIE,
      kind: "movie",
      in: { collection: SHOW },
    });
    expect(playerParams(intent!)).toEqual({ id: MOVIE, from: "start", collection: SHOW });
  });

  it("plays alone from Search, outside any container", () => {
    const intent = { id: MOVIE, from: "start", in: { collection: SHOW } } as const;
    expect(playerParams(intent, true)).toEqual({ id: MOVIE, from: "start", alone: "1" });
  });
});

describe("playerParams", () => {
  it("marks a play from Search alone, and no other", () => {
    expect(playerParams({ id: MOVIE, from: "resume" }, true)).toEqual({
      id: MOVIE,
      from: "resume",
      alone: "1",
    });
    expect(playerParams({ id: MOVIE, from: "start" })).toEqual({ id: MOVIE, from: "start" });
  });

  it("carries the edition, alone or not", () => {
    const resume = { id: MOVIE, from: "resume", edition: DEFAULT_EDITION } as const;
    expect(playerParams(resume)).toEqual({ ...resume });
    expect(playerParams(resume, true)).toEqual({ ...resume, alone: "1" });
  });
});
