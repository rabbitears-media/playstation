import type { Schemas } from "@rabbit-ears/core";
import { describe, expect, it } from "vitest";
import { homeSections } from "./home";

const AT = "2026-12-24T00:00:00Z";
const LIB = "00000000-0000-4000-8000-0000000000ff";

const item = (id: string, kind: Schemas["ItemKind"], more: Partial<Schemas["Item"]> = {}) =>
  ({
    id,
    kind,
    libraryId: LIB,
    parsedTitle: `Title ${id.slice(-2)}`,
    addedAt: AT,
    createdAt: AT,
    modifiedAt: AT,
    ...more,
  }) satisfies Schemas["Item"];

const state = (itemId: string, positionMs: number, watchStep: number) =>
  ({
    itemId,
    positionMs,
    watched: false,
    playCount: 0,
    changedAt: AT,
    watchStep,
  }) satisfies Schemas["WatchState"];

const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;

const MOVIE = item(id(1), "movie", {
  metadata: { provider: "tmdb", status: "matched", title: "Arrival", runtimeMinutes: 100 },
  parsedYear: 2016,
  posterUrl: "/api/v2/artwork/posters/arrival.jpg",
  backdropUrl: "/api/v2/artwork/backdrops/arrival.jpg",
});
const EPISODE = item(id(2), "episode", {
  showTitle: "Severance",
  seasonNumber: 2,
  episodeNumber: 3,
  metadata: { provider: "tmdb", status: "matched", title: "Who Is Alive?", runtimeMinutes: 50 },
  posterUrl: "/api/v2/artwork/stills/s2e3.jpg",
});
const SHOW = item(id(3), "show", {
  metadata: { provider: "tmdb", status: "matched", title: "Andor" },
});
const SEASON = item(id(4), "season", { showTitle: "Andor", seasonNumber: 1 });
const VIDEO = {
  id: id(5),
  libraryId: LIB,
  channelId: id(6),
  channelTitle: "Channel",
  title: "A video",
  durationMs: 600_000,
  watched: false,
  positionMs: 300_000,
  addedAt: AT,
} satisfies Schemas["YouTubeVideo"];

const home: Schemas["Home"] = {
  rows: [
    {
      kind: "continue_watching",
      entries: [
        { item: EPISODE, watchState: state(EPISODE.id, 20 * 60_000, 40) },
        { item: MOVIE, watchState: state(MOVIE.id, 75 * 60_000, 75) },
        { video: VIDEO },
      ],
    },
    { kind: "next_up", entries: [{ item: EPISODE }] },
    { kind: "recently_added", entries: [] },
    {
      kind: "occasion",
      occasion: {
        id: id(7),
        name: "Winter",
        headline: "For the holidays",
        wash: { strength: 100, brightness: 0, sharpness: 0, reach: 100 },
        anchorDate: "2026-12-25",
        firstDate: "2026-12-01",
        lastDate: "2026-12-31",
      },
      entries: [
        { item: MOVIE },
        {
          item: SHOW,
          showProgress: {
            showId: SHOW.id,
            seasons: 2,
            episodes: 20,
            unwatched: 18,
            inProgress: false,
          },
        },
        { item: SEASON },
      ],
    },
  ],
};

describe("homeSections", () => {
  const sections = homeSections(home);

  it("keeps the server's order and leaves out empty rows", () => {
    expect(sections.map((s) => s.kind)).toEqual(["continue_watching", "next_up", "occasion"]);
    expect(sections.map((s) => s.title)).toEqual([
      "Also in progress",
      "Next up",
      "For the holidays",
    ]);
  });

  it("keys a row by its kind and occasion, whatever rows come before it", () => {
    const without = homeSections({ rows: home.rows.slice(1) });
    const keyOf = (all: typeof sections, kind: string) => all.find((s) => s.kind === kind)?.key;
    expect(keyOf(without, "next_up")).toBe(keyOf(sections, "next_up"));
    expect(keyOf(without, "occasion")).toBe(keyOf(sections, "occasion"));
    expect(new Set(sections.map((s) => s.key)).size).toBe(sections.length);
  });

  it("makes Continue watching's first title the hero, saying what is left of it", () => {
    const [cw] = sections;
    expect(cw.hero).toMatchObject({
      id: EPISODE.id,
      title: "Severance",
      line: "S2 E3 · Who Is Alive? · 30m left",
      fraction: 0.4,
      edition: "default",
      open: { name: "detail", params: { id: EPISODE.id } },
    });
    expect(cw.tiles.map((t) => t.id)).toEqual([MOVIE.id, VIDEO.id]);
    expect(cw.wide).toBe(true);
  });

  it("carries the edition its watch state names, and none without a state", () => {
    const ED = "e1000000-0000-4000-8000-000000000002";
    const hero = (watchState?: Schemas["WatchState"]) =>
      homeSections({
        rows: [{ kind: "continue_watching", entries: [{ item: EPISODE, watchState }] }],
      })[0].hero;
    expect(hero({ ...state(EPISODE.id, 60_000, 5), editionId: ED })?.edition).toBe(ED);
    expect(hero()?.edition).toBeUndefined();
  });

  it("draws the rest in progress wide with what is left, a movie by its backdrop", () => {
    const [movie, video] = sections[0].tiles;
    expect(movie).toMatchObject({
      title: "Arrival",
      line: "25m left",
      art: MOVIE.backdropUrl,
      step: 75,
      fraction: 0.75,
      play: { id: MOVIE.id, kind: "movie" },
    });
    // A video plays but opens no page here.
    expect(video).toMatchObject({ step: 50, play: { id: VIDEO.id, kind: "video" } });
    expect(video.open).toBeUndefined();
  });

  it("marks a title with no state unwatched and a show by its progress", () => {
    const [next] = sections[1].tiles;
    expect(next).toMatchObject({ title: "Severance", step: 0 });
    const [movie, show, season] = sections[2].tiles;
    expect(movie).toMatchObject({ line: "1h 40m · 2016", art: MOVIE.posterUrl, step: 0 });
    expect(show).toMatchObject({ title: "Andor", line: "2 seasons", step: 10 });
    expect(show.play).toEqual({ id: SHOW.id, kind: "show" });
    expect(season.step).toBeUndefined();
  });

  it("opens a season's page from its tile and every other title's detail", () => {
    const [movie, show, season] = sections[2].tiles;
    expect(movie.open).toEqual({ name: "detail", params: { id: MOVIE.id } });
    expect(show.open).toEqual({ name: "detail", params: { id: SHOW.id } });
    expect(season.open).toEqual({ name: "season", params: { id: SEASON.id } });
    expect(season.play).toEqual({ id: SEASON.id, kind: "season" });
  });

  it("has no hero without Continue watching", () => {
    expect(homeSections({ rows: [home.rows[1]] })[0].hero).toBeUndefined();
  });

  it("leaves out a row of a kind a newer server adds", () => {
    const newer = { ...home.rows[1], kind: "trending" as "next_up" };
    expect(homeSections({ rows: [newer, home.rows[1]] }).map((s) => s.kind)).toEqual([
      home.rows[1].kind,
    ]);
  });

  it("leaves out entries of a kind a newer server adds, the hero's too", () => {
    const unknown = {} as Schemas["HomeEntry"];
    const rows = homeSections({
      rows: [
        { kind: "continue_watching", entries: [unknown, { item: MOVIE }, unknown] },
        { kind: "next_up", entries: [unknown, { item: EPISODE }, unknown] },
        { kind: "recently_added", entries: [unknown] },
      ],
    });
    expect(rows.map((s) => s.kind)).toEqual(["continue_watching", "next_up"]);
    expect(rows[0].hero?.id).toBe(MOVIE.id);
    expect(rows[0].tiles).toEqual([]);
    expect(rows[1].tiles.map((t) => t.id)).toEqual([EPISODE.id]);
  });
});

describe("an entry of a playlist or collection", () => {
  const PLAYLIST = id(20);
  const COLLECTION = id(21);
  const progress = {
    status: "resuming",
    index: 3,
    count: 9,
    startedAt: AT,
    changedAt: AT,
  } as const;
  const playlist = {
    id: PLAYLIST,
    profileId: id(22),
    name: "Mix",
    kind: "movies",
    access: "owner",
    itemCount: 9,
    durationMs: 0,
    createdAt: AT,
    modifiedAt: AT,
  } satisfies Schemas["Playlist"];
  const collection = {
    id: COLLECTION,
    tmdbId: 1,
    name: "Saga",
    movieCount: 4,
    unwatchedCount: 2,
    inProgress: true,
    createdAt: AT,
    modifiedAt: AT,
  } satisfies Schemas["Collection"];
  const [cw, recent] = homeSections({
    rows: [
      {
        kind: "continue_watching",
        entries: [
          {
            item: EPISODE,
            watchState: state(EPISODE.id, 60_000, 5),
            playlist,
            playlistProgress: { ...progress, playlistId: PLAYLIST },
          },
          {
            item: MOVIE,
            collection,
            collectionProgress: { ...progress, collectionId: COLLECTION },
          },
        ],
      },
      { kind: "on_now", entries: [{ item: MOVIE }] },
      { kind: "recently_added", entries: [{ video: VIDEO }] },
    ],
  });

  it("plays in its playlist at its row, or in its collection", () => {
    expect(cw.hero?.in).toEqual({ playlist: PLAYLIST, n: 3 });
    expect(cw.tiles[0].play).toEqual({
      id: MOVIE.id,
      kind: "movie",
      in: { collection: COLLECTION },
    });
    expect(cw.tiles[0].line).toBe("1h 40m left · 4 of 9 in Saga");
  });

  it("opens its page told the container, from the tile and the hero's Details", () => {
    expect(cw.hero?.open).toEqual({
      name: "detail",
      params: { id: EPISODE.id, playlist: PLAYLIST, n: "3" },
    });
    expect(cw.tiles[0].open).toEqual({
      name: "detail",
      params: { id: MOVIE.id, collection: COLLECTION },
    });
  });

  it("leaves out On now, as stations do not play here", () => {
    expect(recent.kind).toBe("recently_added");
  });

  it("plays a video from its tile, as it has no page", () => {
    expect(recent.tiles[0].open).toBeUndefined();
    expect(recent.tiles[0].play).toEqual({ id: VIDEO.id, kind: "video" });
  });
});
