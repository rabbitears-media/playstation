import { createApi, type Schemas } from "@rabbit-ears/core";
import { showSub } from "@rabbit-ears/core/format";
import { describe, expect, it } from "vitest";
import { DEFAULT_EDITION, playRoute } from "./play-key";
import { search, searchSections } from "./search";

const P = "00000000-0000-4000-8000-0000000000aa";
const AT = "2026-12-24T00:00:00Z";
const LIB = "00000000-0000-4000-8000-0000000000ff";
const MOVIE = "00000000-0000-4000-8000-000000000001";
const EPISODE = "00000000-0000-4000-8000-000000000002";
const SHOW = "00000000-0000-4000-8000-000000000003";

const item = (id: string, kind: Schemas["ItemKind"], more: Partial<Schemas["Item"]> = {}) =>
  ({
    id,
    kind,
    libraryId: LIB,
    parsedTitle: id,
    addedAt: AT,
    createdAt: AT,
    modifiedAt: AT,
    ...more,
  }) satisfies Schemas["Item"];

const result: Schemas["SearchResult"] = {
  movies: [item(MOVIE, "movie")],
  shows: [item(SHOW, "show")],
  episodes: [item(EPISODE, "episode", { showTitle: "Andor" })],
  people: [{ id: "00000000-0000-4000-8000-000000000009", name: "Someone" }],
  artists: [],
  albums: [],
  songs: [],
  channels: [],
  videos: [],
};

/** A viewer whose server answers search, watch states and show progress; the requests made land in asked. */
function viewer(features?: string[]) {
  const asked: string[] = [];
  const answers: Record<string, unknown> = {
    "/search": result,
    [`/profiles/${P}/watch-state`]: {
      items: [
        {
          itemId: EPISODE,
          positionMs: 60_000,
          watched: false,
          playCount: 0,
          changedAt: AT,
          watchStep: 10,
        },
      ],
    },
    [`/profiles/${P}/watch-state/${EPISODE}`]: {
      itemId: EPISODE,
      positionMs: 60_000,
      watched: false,
      playCount: 0,
      changedAt: AT,
    },
    [`/profiles/${P}/show-progress`]: {
      items: [
        { showId: SHOW, seasons: 1, episodes: 4, unwatched: 4, inProgress: false, watchStep: 0 },
      ],
    },
  };
  const fetch = async (req: Request) => {
    const url = new URL(req.url);
    const path = url.pathname.replace("/api/v2", "");
    asked.push(path + url.search);
    const body = answers[path];
    return new Response(JSON.stringify(body ?? { error: "not found" }), {
      status: body ? 200 : 404,
      headers: { "content-type": "application/json" },
    });
  };
  return {
    ctx: {
      api: createApi({ baseUrl: "http://server/api/v2", fetch }),
      profile: { id: P },
      health: { features },
    },
    asked,
  };
}

describe("search", () => {
  it("asks for the trimmed text and keeps movies, then TV, episodes first", async () => {
    const { ctx, asked } = viewer();
    const sections = await search(ctx, "  andor ");
    expect(asked[0]).toBe("/search?q=andor&limit=20");
    expect(sections.map((s) => [s.title, s.tiles.map((t) => t.id)])).toEqual([
      ["Movies", [MOVIE]],
      ["TV", [EPISODE, SHOW]],
    ]);
    expect(sections[1].tiles.map((t) => t.step)).toEqual([10, 0]);
  });

  it("reads only the hits' states and progress from a server that filters them", async () => {
    const { ctx, asked } = viewer(["watch-state-filters"]);
    const [, tv] = await search(ctx, "a");
    const queries = asked.slice(1).map((a) => decodeURIComponent(a));
    expect(queries).toEqual([
      `/profiles/${P}/watch-state?itemIds=${MOVIE}&itemIds=${EPISODE}&limit=200&offset=0`,
      `/profiles/${P}/show-progress?showIds=${SHOW}&limit=200&offset=0`,
    ]);
    expect(tv.tiles.map((t) => t.step)).toEqual([10, 0]);
  });

  it("says a show's seasons and draws a movie's and an episode's progress, as the tabs do", async () => {
    const runtime = {
      metadata: { provider: "tmdb", status: "matched", runtimeMinutes: 100 },
    } as const;
    const withRuntime: Schemas["SearchResult"] = {
      ...result,
      movies: [item(MOVIE, "movie", runtime)],
      episodes: [item(EPISODE, "episode", { ...runtime, showTitle: "Andor" })],
      shows: [item(SHOW, "show", { metadata: { ...runtime.metadata, runtimeMinutes: 45 } })],
    };
    const states = {
      [MOVIE]: {
        itemId: MOVIE,
        positionMs: 3_000_000,
        watched: false,
        playCount: 0,
        changedAt: AT,
      },
      [EPISODE]: {
        itemId: EPISODE,
        positionMs: 1_500_000,
        watched: false,
        playCount: 0,
        changedAt: AT,
      },
    };
    const progress = {
      [SHOW]: { showId: SHOW, seasons: 3, episodes: 4, unwatched: 4, inProgress: false },
    };
    const [movies, tv] = searchSections(withRuntime, { states, progress });
    expect(movies.tiles[0].fraction).toBeCloseTo(0.5);
    expect(tv.tiles.map((t) => t.fraction)).toEqual([0.25, undefined]);
    expect(tv.tiles[1].line).toBe(showSub(withRuntime.shows[0], 3));
    expect(tv.tiles[1].line).toContain("3 seasons");
  });

  it("asks nothing for blank text", async () => {
    const { ctx, asked } = viewer();
    expect(await search(ctx, "   ")).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("opens a hit's page with alone passed on", async () => {
    const [movies, tv] = await search(viewer().ctx, "a");
    expect(movies.tiles[0].open).toEqual({ name: "detail", params: { id: MOVIE, alone: "1" } });
    expect(tv.tiles[1].open).toEqual({ name: "detail", params: { id: SHOW, alone: "1" } });
  });

  it("plays a hit alone, resuming it where it has progress", async () => {
    const { ctx } = viewer();
    const [, tv] = await search(ctx, "a");
    expect(await playRoute(ctx, tv.tiles[0])).toEqual({
      id: EPISODE,
      from: "resume",
      edition: DEFAULT_EDITION,
      alone: "1",
    });
  });
});
