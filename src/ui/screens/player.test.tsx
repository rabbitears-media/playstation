import type { Schemas } from "@rabbit-ears/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { Profiler, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { account, ADULT, FakeServer, json, me, none, testModel } from "../../app/test-server";
import type { Action, Input } from "../../platform/platform";
import { InputProvider } from "../input";
import { ModelContext } from "../model-context";
import { NavProvider, useNav, type Params } from "../nav";
import { Player } from "./player";

const ITEM = "c0000000-0000-4000-8000-000000000001";
const NEXT = "c0000000-0000-4000-8000-000000000002";
const PL = "90000000-0000-4000-8000-000000000001";
const S1 = "50000000-0000-4000-8000-000000000001";
const S2 = "50000000-0000-4000-8000-000000000002";

const FILE = "f0000000-0000-4000-8000-000000000001";

const stream = (sessionId: string, positionMs = 0) =>
  ({
    sessionId,
    mediaFileId: FILE,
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
    positionMs,
    negotiated: { verdict: "direct_play", width: 1920, height: 1080, bitrate: 8_000_000 },
    rungs: [],
    sidecars: [],
  }) satisfies Schemas["PlaybackStream"];

/** The player pushed over nothing, as a detail page or Search pushes it; "left" once it pops. */
function Pushed({ params }: { params: Params }) {
  const { stack, push } = useNav();
  useEffect(() => push("player", params), [push, params]);
  const top = stack[stack.length - 1];
  return top ? <Player params={top.params} /> : <div data-testid="left" />;
}

function show(
  server: FakeServer,
  params: Params,
  profile: Partial<Schemas["Account"]> = {},
  client = new QueryClient(),
) {
  const model = testModel(server, "token", me([account(ADULT, "Ana", profile)]));
  model.chooseProfile(ADULT);
  model.platform.playback = { snapshot: async () => ({}) as never, load: () => () => {} };
  let listener: ((a: Action) => void) | undefined;
  const input: Input = { listen: (fn) => ((listener = fn), () => {}) };
  const commits = { count: 0 };
  render(
    <ModelContext.Provider value={model}>
      <QueryClientProvider client={client}>
        <InputProvider input={input} back={() => {}}>
          <NavProvider>
            <Profiler id="player" onRender={() => commits.count++}>
              <Pushed params={params} />
            </Profiler>
          </NavProvider>
        </InputProvider>
      </QueryClientProvider>
    </ModelContext.Provider>,
  );
  return { send: (a: Action) => act(() => listener!(a)), commits };
}

/** Plays the element to its end, as a browser does. */
function end() {
  const v = screen.getByTestId("player").querySelector("video")!;
  Object.defineProperty(v, "duration", { value: 1500, configurable: true });
  act(() => void v.dispatchEvent(new Event("ended")));
}

/**
 * The element's playhead as a browser moves it: a seek tells of it, and reaching the end ends
 * playback. to plays on to s.
 */
function playhead(length = 1000) {
  const v = screen.getByTestId("player").querySelector("video")!;
  let now = 0;
  Object.defineProperty(v, "currentTime", {
    configurable: true,
    get: () => now,
    set: (t: number) => {
      now = t;
      for (const e of ["seeked", "timeupdate", ...(t >= length ? ["ended"] : [])])
        v.dispatchEvent(new Event(e));
    },
  });
  Object.defineProperty(v, "duration", { configurable: true, get: () => length });
  Object.defineProperty(v, "ended", { configurable: true, get: () => now >= length });
  return {
    at: () => now,
    to: (t: number) =>
      act(() => {
        now = t;
        v.dispatchEvent(new Event("timeupdate"));
      }),
  };
}

/** For a wait that spans a real timer, as a skip's settling, or a player's start: slow in a busy run. */
const PATIENT = { timeout: 3000 };

const started = (server: FakeServer, n = 1) =>
  waitFor(
    () => expect(server.keys().filter((k) => k === "POST /playback/sessions")).toHaveLength(n),
    PATIENT,
  );

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Player", () => {
  it("ends the session where it is on Back, and leaves", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(`DELETE /playback/sessions/${S1}`, none());
    const { send } = show(server, { id: ITEM, from: "resume" });
    await started(server);
    send("back");
    await waitFor(() => expect(server.keys()).toContain(`DELETE /playback/sessions/${S1}`));
    expect(screen.getByTestId("left")).toBeTruthy();
    const end = server.sent.find((s) => s.key === `DELETE /playback/sessions/${S1}`)!;
    expect(end.query.get("positionMs")).toBe("0");
  });

  it("resumes in the edition the resume position belongs to", async () => {
    const ED = "e1000000-0000-4000-8000-000000000002";
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(`GET /profiles/${ADULT}/watch-state/${ITEM}`, {
        itemId: ITEM,
        positionMs: 600_000,
        editionId: ED,
        watched: false,
        playCount: 0,
        changedAt: "2026-12-01T00:00:00Z",
      });
    show(server, { id: ITEM, from: "resume" });
    await started(server);
    const start = server.sent.find((s) => s.key === "POST /playback/sessions")!;
    expect(start.body).toMatchObject({ itemId: ITEM, editionId: ED });
    expect(start.body).not.toHaveProperty("positionMs");
  });

  it("asks the server for no edition when the route names the default's", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(`GET /profiles/${ADULT}/watch-state/${ITEM}`, new TypeError("must not be read"));
    show(server, { id: ITEM, from: "resume", edition: "default" });
    await started(server);
    expect(server.keys().some((k) => k.includes("/watch-state/"))).toBe(false);
    const start = server.sent.find((s) => s.key === "POST /playback/sessions")!;
    expect(start.body).not.toHaveProperty("editionId");
  });

  describe("its title", () => {
    const movie = {
      id: ITEM,
      kind: "movie",
      libraryId: "00000000-0000-4000-8000-0000000000ff",
      parsedTitle: "Arrival",
      addedAt: "2026-12-01T00:00:00Z",
      createdAt: "2026-12-01T00:00:00Z",
      modifiedAt: "2026-12-01T00:00:00Z",
    } satisfies Schemas["Item"];
    const play = () =>
      new FakeServer()
        .on("POST /playback/sessions", json(stream(S1), 201))
        .on(`GET /items/${ITEM}`, movie);

    it("comes from the detail page's cached item, with no request of its own", async () => {
      const server = play();
      const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
      client.setQueryData(["detail", ITEM, ADULT], { kind: "title", item: movie });
      show(server, { id: ITEM, from: "start" }, {}, client);
      await started(server);
      expect(await screen.findByText("Arrival")).toBeTruthy();
      expect(server.keys()).not.toContain(`GET /items/${ITEM}`);
    });

    it("is fetched when the detail page's cache holds nothing of it", async () => {
      const server = play();
      show(server, { id: ITEM, from: "start" });
      expect(await screen.findByText("Arrival")).toBeTruthy();
      expect(server.keys()).toContain(`GET /items/${ITEM}`);
    });
  });

  it("asks for no Up next after a title played alone, and leaves at its end", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(`DELETE /playback/sessions/${S1}`, none())
      .on(`GET /profiles/${ADULT}/up-next/${ITEM}`, { itemId: NEXT, kind: "episode", title: "x" });
    show(server, { id: ITEM, from: "start", alone: "1" });
    await started(server);
    end();
    await waitFor(() => expect(screen.getByTestId("left")).toBeTruthy());
    expect(server.keys()).toContain(`DELETE /playback/sessions/${S1}`);
    expect(server.keys().some((k) => k.includes("/up-next/"))).toBe(false);
  });

  it("offers Up next in the playlist it plays in, and Play plays it there from the start", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201), json(stream(S2), 201))
      .on(`DELETE /playback/sessions/${S1}`, none())
      .on(`GET /profiles/${ADULT}/up-next/${ITEM}`, {
        itemId: NEXT,
        kind: "episode",
        title: "Severance · S1 E2 · Half Loop",
        index: 4,
      });
    const { send } = show(server, { id: ITEM, from: "resume", playlist: PL, n: "3" });
    await started(server);
    end();
    await screen.findByText("Next up: Severance · S1 E2 · Half Loop");
    const ask = server.sent.find((s) => s.key.includes("/up-next/"))!;
    expect(Object.fromEntries(ask.query)).toEqual({ playlistId: PL, index: "3" });
    send("playPause");
    await started(server, 2);
    const starts = server.sent.filter((s) => s.key === "POST /playback/sessions");
    expect(starts.map((s) => s.body)).toEqual([
      expect.objectContaining({ itemId: ITEM, playlistId: PL, index: 3 }),
      expect.objectContaining({ itemId: NEXT, positionMs: 0, playlistId: PL, index: 4 }),
    ]);
    expect(starts[0].body).not.toHaveProperty("positionMs");
  });
});

describe("a title that has played to its end, before Up next answers", () => {
  it("acts only on Back, which leaves", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(`DELETE /playback/sessions/${S1}`, none())
      .on(`GET /profiles/${ADULT}/up-next/${ITEM}`, () => new Promise<Response>(() => {}));
    const { send } = show(server, { id: ITEM, from: "resume" });
    await started(server);
    const v = screen.getByTestId("player").querySelector("video")!;
    act(() => void v.dispatchEvent(new Event("loadeddata")));
    const head = playhead();
    end();
    await waitFor(() => expect(server.keys().some((k) => k.includes("/up-next/"))).toBe(true));
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    play.mockClear();
    send("select");
    send("playPause");
    send("right");
    send("select");
    expect(play).not.toHaveBeenCalled();
    expect(head.at()).toBe(0);
    expect(screen.queryByTestId("left")).toBeNull();
    send("back");
    await waitFor(() => expect(screen.getByTestId("left")).toBeTruthy());
  });
});

describe("Skip Intro and Skip Credits", () => {
  const segment = (n: number, kind: "intro" | "credits", startMs: number, endMs: number) => ({
    id: `60000000-0000-4000-8000-00000000000${n}`,
    kind,
    startMs,
    endMs,
    source: "audio" as const,
  });
  // The file in play runs 1000 s: its intro from 5 s to 60 s, its credits from 900 s to 940 s.
  const both = [segment(0, "intro", 5_000, 60_000), segment(1, "credits", 900_000, 940_000)];
  /** The file in play; with segments, the server's skip setting is on. */
  const file = (segments?: unknown[]) => ({
    id: FILE,
    path: "/media/x.mkv",
    sizeBytes: 1,
    fileModifiedAt: "2026-12-01T00:00:00Z",
    durationMs: 1_000_000,
    tracks: [],
    chapters: [],
    createdAt: "2026-12-01T00:00:00Z",
    modifiedAt: "2026-12-01T00:00:00Z",
    ...(segments ? { segments } : {}),
  });
  const skipControl = () => screen.queryByRole("button", { name: /^Skip (Intro|Credits)$/ });

  async function playing(
    profile: Partial<Schemas["Account"]>,
    segments: unknown[] | null = both,
    positionMs = 0,
    server = new FakeServer(),
  ) {
    server
      .on("POST /playback/sessions", json(stream(S1, positionMs), 201))
      .on(`DELETE /playback/sessions/${S1}`, none())
      .on("GET /media-files", { items: [file(segments ?? undefined)] });
    const shown = show(server, { id: ITEM, from: "start" }, profile);
    await started(server);
    await waitFor(() => expect(server.keys()).toContain("GET /media-files"));
    // The page of files is read a beat after it is asked for.
    await act(() => new Promise((r) => setTimeout(r, 10)));
    const p = playhead();
    const v = screen.getByTestId("player").querySelector("video")!;
    act(() => void v.dispatchEvent(new Event("loadeddata")));
    return { ...shown, p };
  }

  it("shows Skip Intro and Skip Credits only inside each, focused, and OK lands at its end", async () => {
    const { p, send } = await playing({});
    p.to(4.9);
    expect(skipControl()).toBeNull();
    p.to(5);
    expect(skipControl()!.textContent).toBe("Skip Intro");
    expect(document.activeElement).toBe(skipControl());
    p.to(59.9);
    send("select");
    expect(p.at()).toBe(60);
    expect(skipControl()).toBeNull();
    p.to(900);
    expect(skipControl()!.textContent).toBe("Skip Credits");
    expect(document.activeElement).toBe(skipControl());
    send("select");
    expect(p.at()).toBe(940);
  });

  it("leaves Play/Pause and the skips to the player while Skip shows", async () => {
    const { p, send } = await playing({});
    const v = screen.getByTestId("player").querySelector("video")!;
    Object.defineProperty(v, "paused", { configurable: true, get: () => false });
    p.to(10);
    send("playPause");
    expect(v.pause).toHaveBeenCalled();
    expect(skipControl()).not.toBeNull();
    send("right");
    await waitFor(() => expect(p.at()).toBe(20), PATIENT);
    expect(skipControl()!.textContent).toBe("Skip Intro");
  });

  it("shows nothing for a kind that is off, nor for a file without segments", async () => {
    const { p } = await playing({ introSkip: "off" });
    p.to(10);
    expect(skipControl()).toBeNull();
    p.to(910);
    expect(skipControl()!.textContent).toBe("Skip Credits");
    cleanup();

    const { p: q } = await playing({}, null);
    q.to(10);
    q.to(910);
    expect(skipControl()).toBeNull();
  });

  it("skips by auto once play reaches it, but shows Skip where the viewer seeked in", async () => {
    const { p, send } = await playing({ introSkip: "auto", creditsSkip: "auto" });
    p.to(1);
    send("right");
    await waitFor(() => expect(p.at()).toBe(11), PATIENT);
    expect(skipControl()!.textContent).toBe("Skip Intro");
    p.to(12);
    expect(p.at()).toBe(12);
    p.to(899);
    p.to(900.25);
    expect(p.at()).toBe(940);
    expect(skipControl()).toBeNull();
    send("left");
    await waitFor(() => expect(p.at()).toBe(930), PATIENT);
    expect(skipControl()!.textContent).toBe("Skip Credits");
    p.to(931);
    expect(p.at()).toBe(931);
  });

  it("skips by auto an intro play starts in, as on resuming there", async () => {
    const { p } = await playing({ introSkip: "auto" }, [segment(0, "intro", 0, 60_000)], 20_000);
    // The element reads 0 until it has moved to where the stream was attached.
    p.to(0);
    expect(p.at()).toBe(0);
    p.to(20);
    expect(p.at()).toBe(60);
  });

  it("ends playback on skipping credits that end within 5 s of the end, so Up next follows", async () => {
    const server = new FakeServer().on(`GET /profiles/${ADULT}/up-next/${ITEM}`, {
      itemId: NEXT,
      kind: "movie",
      title: "T22",
    });
    const { p, send } = await playing({}, [segment(1, "credits", 900_000, 996_000)], 0, server);
    p.to(950);
    send("select");
    expect(p.at()).toBe(1000);
    expect(await screen.findByText("Next up: T22")).toBeTruthy();
    expect(skipControl()).toBeNull();
    expect(server.keys()).toContain(`DELETE /playback/sessions/${S1}`);
  });

  it("lets Skip Credits go at the end, where the element runs a little short of the credits", async () => {
    await playing({}, [segment(1, "credits", 900_000, 1_000_000)]);
    const short = playhead(999.99);
    short.to(950);
    expect(skipControl()!.textContent).toBe("Skip Credits");
    short.to(999.99);
    expect(skipControl()).toBeNull();
    // The last timeupdate can come before the end.
    short.to(999.9);
    expect(skipControl()).not.toBeNull();
    const v = screen.getByTestId("player").querySelector("video")!;
    act(() => void v.dispatchEvent(new Event("ended")));
    expect(skipControl()).toBeNull();
  });
});

describe("the clock", () => {
  afterEach(() => vi.useRealTimers());

  /** Playing with the controls up, the picture then still, as a remote left alone. */
  async function watching() {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(`DELETE /playback/sessions/${S1}`, none());
    const shown = show(server, { id: ITEM, from: "start" });
    await started(server);
    const v = screen.getByTestId("player").querySelector("video")!;
    Object.defineProperty(v, "paused", { configurable: true, get: () => false });
    const p = playhead(3600);
    vi.useFakeTimers();
    act(() => {
      v.dispatchEvent(new Event("loadeddata"));
      v.dispatchEvent(new Event("playing"));
    });
    const played = () => screen.getByTestId("player-controls").querySelectorAll(".player-time")[0];
    return { ...shown, p, played, v };
  }

  it("keeps time while the controls show, the left side as the right", async () => {
    const { p, played } = await watching();
    p.to(65);
    expect(played().textContent).toBe("1:05");
    p.to(125);
    expect(played().textContent).toBe("2:05");
    const left = screen.getByTestId("player-controls").querySelectorAll(".player-time")[1];
    expect(left.textContent).toBe("-57:55");
  });

  it("is silent while the controls are hidden, and paints the current time as they show", async () => {
    const { p, played, send, commits } = await watching();
    p.to(65);
    act(() => void vi.advanceTimersByTime(5000));
    expect(screen.getByTestId("player-controls").className).toContain("faded");
    const before = commits.count;
    p.to(66);
    p.to(67);
    expect(commits.count).toBe(before);
    expect(played().textContent).toBe("1:05");
    send("playPause");
    expect(screen.getByTestId("player-controls").className).not.toContain("faded");
    expect(played().textContent).toBe("1:07");
    p.to(68);
    expect(played().textContent).toBe("1:08");
  });

  it("skips from the element's own time and length", async () => {
    const { p, send } = await watching();
    p.to(100);
    send("right");
    act(() => void vi.advanceTimersByTime(700));
    expect(p.at()).toBe(110);
  });
});
