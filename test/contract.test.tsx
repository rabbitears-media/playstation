// The server's recorded answers, read through the app's own code: the oldest server it supports,
// the one it is built for, and that one with fields, values and features no client has seen.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { readDetail } from "../src/app/detail";
import { homeSections, readHome } from "../src/app/home";
import { libraryTiles, readProgress, readStates, readTitles } from "../src/app/library";
import { unauthorized } from "../src/app/mismatch";
import { Model } from "../src/app/model";
import { PlaybackSession } from "../src/app/playback";
import { openWho, profilesOf } from "../src/app/profiles";
import { search } from "../src/app/search";
import { findServer } from "../src/app/server";
import { BASE, json, none, testPlatform } from "../src/app/test-server";
import { API_VERSION } from "../src/app/version";
import { App } from "../src/ui/app";
import { setAutoplay } from "@rabbit-ears/core/data";

const SETS = ["0.60.0", "current", "future"];
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

interface Recorded {
  file: string;
  operationId: string;
  method: string;
  path: string;
  status: number;
}

function recorded(set: string) {
  const read = (file: string) => JSON.parse(readFileSync(`test/contract/${set}/${file}`, "utf8"));
  const files: Recorded[] = read("manifest.json").files.filter((f: Recorded) =>
    f.file.endsWith(".json"),
  );
  const answer = (file: string) => read(file);
  const path = (file: string) => new URL(files.find((f) => f.file === file)!.path, BASE);
  return { files, answer, path };
}

/**
 * A server answering each request with the set's recorded answer for that method and path: the
 * same path first, else one with other ids; a success before a refusal; then the one whose query
 * matches most. A read it holds no answer for is an empty page, a write an empty success.
 */
function transport(set: string) {
  const { files, answer } = recorded(set);
  return async (req: Request): Promise<Response> => {
    const url = new URL(req.url);
    const ids = (p: string) => p.replace(UUID, "{id}");
    const score = (f: Recorded) => {
      const at = new URL(f.path, BASE);
      if (f.method !== req.method || ids(at.pathname) !== ids(url.pathname)) return -1;
      const same = [...at.searchParams].filter(([k, v]) => url.searchParams.get(k) === v).length;
      return (at.pathname === url.pathname ? 100 : 0) + (f.status < 300 ? 10 : 0) + same;
    };
    const best = files
      .map((f) => ({ f, s: score(f) }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => b.s - a.s)[0];
    if (best) return json(answer(best.f.file), best.f.status);
    return req.method === "GET" ? json({ items: [] }) : none();
  };
}

/** A Model signed in to the set's server, browsing as the profile its Home was recorded for. */
function signedIn(set: string) {
  const { answer, path } = recorded(set);
  const model = new Model(testPlatform(transport(set)));
  model.connect({ base: BASE, health: answer("getHealth.json") });
  model.signedIn({ token: "tok", me: answer("getMe.json") });
  model.chooseProfile(path("getHome.json").pathname.split("/")[4]);
  return model;
}

afterEach(cleanup);

it("holds the current answers of the server release core is pinned to", () => {
  expect(recorded("current").answer("getHealth.json").version).toBe(API_VERSION);
});

describe.each(SETS)("the %s server's answers", (set) => {
  const { answer, path } = recorded(set);
  const idOf = (file: string) => path(file).pathname.split("/").pop()!;

  it("finds the server by its Health", async () => {
    const found = await findServer("media.example.com", transport(set));
    expect(found.health.version).toBe(answer("getHealth.json").version);
  });

  it("reads Who's watching from Me", async () => {
    const model = signedIn(set);
    const me = await openWho(model);
    expect(profilesOf(me).map((p) => typeof p.name)).toContain("string");
  });

  it("reads Me's 401 as the server no longer taking the token", async () => {
    const model = new Model(testPlatform(async () => json(answer("getMe-401.json"), 401)));
    model.connect({ base: BASE, health: answer("getHealth.json") });
    model.signedIn({ token: "tok", me: answer("getMe.json") });
    expect(unauthorized(await openWho(model).catch((e: unknown) => e))).toBe(true);
  });

  it("reads Home's rows, each named, every tile titled", async () => {
    const sections = homeSections(await readHome(signedIn(set).viewer));
    expect(sections.length).toBeGreaterThan(0);
    for (const s of sections) {
      expect(typeof s.title).toBe("string");
      for (const t of s.tiles) expect(typeof t.title).toBe("string");
    }
  });

  it("reads the TV and Movies tabs", async () => {
    const ctx = signedIn(set).viewer;
    for (const kind of ["tv", "movies"] as const) {
      const marks =
        kind === "tv" ? { progress: await readProgress(ctx) } : { states: await readStates(ctx) };
      const tiles = libraryTiles(await readTitles(ctx, kind), marks);
      expect(tiles.length).toBeGreaterThan(0);
      for (const t of tiles) expect(typeof t.title).toBe("string");
    }
  });

  it("reads a movie's page, a show's page with its seasons and episodes, and one not found", async () => {
    const ctx = signedIn(set).viewer;
    expect((await readDetail(ctx, idOf("getItem-movie.json")))?.kind).toBe("title");
    const show = await readDetail(ctx, idOf("getItem-show.json"));
    expect(show?.kind).toBe("show");
    expect(show?.kind === "show" && show.seasons.length).toBeGreaterThan(0);
    expect(await readDetail(ctx, idOf("getItem-404.json"))).toBeUndefined();
  });

  it("reads Search's matches", async () => {
    const q = path("search.json").searchParams.get("q")!;
    const sections = await search(signedIn(set).viewer, q);
    expect(sections.flatMap((s) => s.tiles).length).toBeGreaterThan(0);
  });

  it("starts playback and saves autoplay", async () => {
    const model = signedIn(set);
    const session = new PlaybackSession(model.api, {
      profileId: model.getState().profileId!,
      itemId: idOf("getItem-movie.json"),
      snapshot: async () => ({}) as never,
    });
    expect(typeof (await session.start()).streamUrl).toBe("string");
    await expect(setAutoplay(model.viewer, true)).resolves.not.toThrow();
  });

  it("launches signed in to Home", async () => {
    const platform = testPlatform(transport(set));
    platform.storage.set(
      "server",
      JSON.stringify({ base: BASE, health: answer("getHealth.json") }),
    );
    platform.storage.set("token", "tok");
    render(<App platform={platform} />);
    const profile = path("getHome.json").pathname.split("/")[4];
    fireEvent.click(await screen.findByTestId(`profile-${profile}`));
    const home = await screen.findByTestId("home");
    await waitFor(() => expect(within(home).queryByText("Loading…")).toBeNull());
    expect(within(home).queryByText("Home isn’t available right now.")).toBeNull();
    expect(home.querySelectorAll("[data-testid^='row-']").length).toBeGreaterThan(0);
    expect(platform.storage.get("token")).toBe("tok");
  });
});
