import type { Schemas } from "@rabbit-ears/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Playback } from "../platform/platform";
import {
  editionFor,
  play,
  REPORT_MS,
  START_WINDOW_MS,
  startAt,
  type PlayOptions,
} from "./playback";
import { DEFAULT_EDITION } from "./play-key";
import { ADULT, BASE, FakeServer, failure, json, none, testModel } from "./test-server";

const ITEM = "c0000000-0000-4000-8000-000000000001";
const S1 = "50000000-0000-4000-8000-000000000001";
const S2 = "50000000-0000-4000-8000-000000000002";

const stream = (sessionId: string, more: Partial<Schemas["PlaybackStream"]> = {}) =>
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
    ...more,
  }) satisfies Schemas["PlaybackStream"];

const snap = {
  decoder: {},
  display: {},
  audioRoute: {},
  network: {},
} as Schemas["CapabilitySnapshot"];

/** A <video> whose clock and pause the test sets, as a browser's would move them. */
function fakeVideo() {
  const v = document.createElement("video");
  const state = { paused: true, currentTime: 0, duration: NaN, ended: false, readyState: 0 };
  for (const k of ["paused", "currentTime", "duration", "ended", "readyState"] as const)
    Object.defineProperty(v, k, {
      get: () => state[k],
      set: (x) => ((state as Record<string, unknown>)[k] = x),
    });
  v.play = async () => {
    state.paused = false;
    v.dispatchEvent(new Event("play"));
  };
  v.pause = () => {
    if (state.paused) return;
    state.paused = true;
    v.dispatchEvent(new Event("pause"));
  };
  return { v, state };
}

function setup(server: FakeServer, over: Partial<PlayOptions> = {}) {
  const model = testModel(server, "token");
  const { v, state } = fakeVideo();
  const loads: {
    url: string;
    stream: Schemas["PlaybackStream"];
    failed: (r: string) => void;
    release: () => void;
  }[] = [];
  const released = vi.fn();
  const playback: Playback = {
    snapshot: async () => snap,
    load: (_video, url, s, failed) => {
      const release = vi.fn(() => released());
      loads.push({ url, stream: s, failed, release });
      return release;
    },
  };
  const ended = vi.fn();
  const failed = vi.fn();
  const hide = { fn: () => {}, unsubscribed: false };
  const shut = { fn: () => {}, unsubscribed: false };
  const playing = play({
    api: model.api,
    base: BASE,
    playback,
    video: v,
    start: { profileId: ADULT, itemId: ITEM, positionMs: startAt("resume") },
    device: "PlayStation",
    skipMode: () => "button",
    segment: () => {},
    ended,
    failed,
    onHide: (fn) => {
      hide.fn = fn;
      return () => void (hide.unsubscribed = true);
    },
    onClose: (fn) => {
      shut.fn = fn;
      return () => void (shut.unsubscribed = true);
    },
    fetch: server.fetch,
    ...over,
  });
  return { v, state, loads, released, ended, failed, playing, hide, shut };
}

const settle = () => vi.advanceTimersByTimeAsync(0);
const bodies = (server: FakeServer, key: string) =>
  server.sent.filter((s) => s.key === key).map((s) => s.body);

describe("play", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("starts with the snapshot, resuming from watch state, and loads the stream on the server", async () => {
    const server = new FakeServer().on("POST /playback/sessions", json(stream(S1), 201));
    const { loads } = setup(server);
    await settle();
    expect(bodies(server, "POST /playback/sessions")).toEqual([
      { profileId: ADULT, itemId: ITEM, snapshot: snap },
    ]);
    expect(loads.map((l) => l.url)).toEqual([`${BASE}/api/v2/streams/${S1}/0/file`]);
  });

  it("asks for the start when played from the start", async () => {
    const server = new FakeServer().on("POST /playback/sessions", json(stream(S1), 201));
    setup(server, { start: { profileId: ADULT, itemId: ITEM, positionMs: startAt("start") } });
    await settle();
    expect(bodies(server, "POST /playback/sessions")[0]).toMatchObject({ positionMs: 0 });
  });

  it("reports every 5 s while playing and once as it pauses, and ends at the position on close", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1, { positionMs: 90_000 }), 201))
      .on(`PUT /playback/sessions/${S1}/position`, none())
      .on(`DELETE /playback/sessions/${S1}`, none());
    const { v, state, released, playing } = setup(server);
    await settle();
    // Before the element has moved to the start, the start is the position.
    await vi.advanceTimersByTimeAsync(REPORT_MS);
    state.currentTime = 95.4;
    v.dispatchEvent(new Event("timeupdate"));
    await vi.advanceTimersByTimeAsync(REPORT_MS);
    v.pause();
    await vi.advanceTimersByTimeAsync(3 * REPORT_MS);
    expect(bodies(server, `PUT /playback/sessions/${S1}/position`)).toEqual([
      { positionMs: 90_000, paused: false },
      { positionMs: 95_400, paused: false },
      { positionMs: 95_400, paused: true },
    ]);
    state.currentTime = 97;
    await playing.close();
    expect(released).toHaveBeenCalledOnce();
    const end = server.sent.find((s) => s.key === `DELETE /playback/sessions/${S1}`)!;
    expect(end.query.get("positionMs")).toBe("97000");
  });

  it("starts a session the server ended during a pause again where it was", async () => {
    const server = new FakeServer()
      .on(
        "POST /playback/sessions",
        json(stream(S1), 201),
        json(stream(S2, { positionMs: 42_000 }), 201),
      )
      .on(`PUT /playback/sessions/${S1}/position`, none(), failure(404, "not_found", "Ended."));
    const { v, state, loads } = setup(server);
    await settle();
    state.currentTime = 42;
    v.pause();
    await v.play();
    await settle();
    expect(bodies(server, "POST /playback/sessions")[1]).toMatchObject({ positionMs: 42_000 });
    expect(loads.map((l) => l.stream.sessionId)).toEqual([S1, S2]);
  });

  it("plays the server's next plan entry when the player fails, and says so when none is left", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(
        `POST /playback/sessions/${S1}/events`,
        json({ action: "restart", stream: stream(S1, { streamKind: "hls" }) }),
        failure(409, "conflict", "No entry left."),
      );
    const { loads, failed } = setup(server);
    await settle();
    loads[0].failed("decode error");
    await settle();
    expect(bodies(server, `POST /playback/sessions/${S1}/events`)).toEqual([
      { kind: "client_failure", positionMs: 0, reason: "decode error" },
    ]);
    expect(loads.map((l) => l.stream.streamKind)).toEqual(["file", "hls"]);
    loads[1].failed("decode error");
    await settle();
    expect(failed).toHaveBeenCalledWith("This title can’t play on this PlayStation.");
  });

  it("ends the session at the end of the title and says it ended, with nothing left to end", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(`DELETE /playback/sessions/${S1}`, none());
    const { v, state, ended, playing } = setup(server);
    await settle();
    Object.assign(state, { duration: 1500, currentTime: 1500, ended: true, paused: true });
    v.dispatchEvent(new Event("pause"));
    v.dispatchEvent(new Event("ended"));
    await settle();
    expect(ended).toHaveBeenCalledOnce();
    await playing.close();
    expect(server.keys().filter((k) => k.startsWith("PUT") || k.startsWith("DELETE"))).toEqual([
      `DELETE /playback/sessions/${S1}`,
    ]);
    const end = server.sent.find((s) => s.key === `DELETE /playback/sessions/${S1}`)!;
    expect(end.query.get("positionMs")).toBe("1500000");
  });

  it("ends a session that started after the player closed, unplayed", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(`DELETE /playback/sessions/${S1}`, none());
    const { loads, playing } = setup(server);
    await playing.close();
    await settle();
    expect(loads).toEqual([]);
    expect(server.keys().filter((k) => k.includes("/playback/"))).toEqual([
      "POST /playback/sessions",
      `DELETE /playback/sessions/${S1}`,
    ]);
  });

  it("says why when the server refuses to start", async () => {
    const server = new FakeServer().on(
      "POST /playback/sessions",
      failure(409, "conflict", "The title is unavailable."),
    );
    const { failed } = setup(server);
    await settle();
    expect(failed).toHaveBeenCalledWith("This title can’t play on this PlayStation.");
  });
});

describe("play's recovery, subtitles and containers", () => {
  const blobs: Blob[] = [];
  const kept = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  const revoked: string[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    blobs.length = 0;
    revoked.length = 0;
    URL.createObjectURL = (b: Blob) => `blob:${blobs.push(b)}`;
    URL.revokeObjectURL = (u: string) => void revoked.push(u);
  });
  afterEach(() => {
    vi.useRealTimers();
    Object.assign(URL, { createObjectURL: kept.create, revokeObjectURL: kept.revoke });
  });

  const EVENTS = `POST /playback/sessions/${S1}/events`;

  it("starts a session the server ended only once until the new one answers", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201), json(stream(S2), 201))
      .on(EVENTS, failure(404, "not_found", "Ended."))
      .on(`POST /playback/sessions/${S2}/events`, failure(404, "not_found", "Ended."));
    const { loads, failed } = setup(server);
    await settle();
    loads[0].failed("network error");
    await settle();
    loads[1].failed("network error");
    await settle();
    expect(server.keys().filter((k) => k === "POST /playback/sessions")).toHaveLength(2);
    expect(loads).toHaveLength(2);
    expect(failed).toHaveBeenCalledWith("Ended.");
  });

  describe("a failure raised while a resume is asked", () => {
    const resumeAnswering = (answer: () => Response) => {
      let release = () => {};
      const held = new Promise<void>((r) => (release = r));
      const server = new FakeServer()
        .on("POST /playback/sessions", json(stream(S1), 201), json(stream(S2), 201))
        .on(`PUT /playback/sessions/${S1}/position`, none(), async () => (await held, answer()))
        .on(EVENTS, json({ action: "restart", stream: stream(S1, { streamKind: "hls" }) }));
      return { server, release };
    };
    const pausedThenPlayed = async (server: FakeServer) => {
      const t = setup(server);
      await settle();
      t.v.pause();
      await t.v.play();
      await settle();
      return t;
    };

    it("is taken up once the resume answers without a restart", async () => {
      const { server, release } = resumeAnswering(none);
      const { loads } = await pausedThenPlayed(server);
      loads[0].failed("decode error");
      await settle();
      expect(bodies(server, EVENTS)).toEqual([]);
      release();
      await settle();
      expect(bodies(server, EVENTS)).toEqual([
        { kind: "client_failure", positionMs: 0, reason: "decode error" },
      ]);
      expect(loads.map((l) => l.stream.streamKind)).toEqual(["file", "hls"]);
    });

    it("is dropped when the resume restarts the session", async () => {
      const { server, release } = resumeAnswering(() => failure(404, "not_found", "Ended."));
      const { loads } = await pausedThenPlayed(server);
      loads[0].failed("decode error");
      release();
      await settle();
      expect(bodies(server, EVENTS)).toEqual([]);
      expect(loads.map((l) => l.stream.sessionId)).toEqual([S1, S2]);
    });

    it("is reported once however many arrive", async () => {
      const { server, release } = resumeAnswering(none);
      const { loads } = await pausedThenPlayed(server);
      loads[0].failed("first");
      loads[0].failed("second");
      release();
      await settle();
      expect(bodies(server, EVENTS)).toEqual([
        { kind: "client_failure", positionMs: 0, reason: "first" },
      ]);
    });
  });

  it("drops a failure raised while a failure is being reported", async () => {
    let answer = () => {};
    const server = new FakeServer().on("POST /playback/sessions", json(stream(S1), 201)).on(
      EVENTS,
      () =>
        new Promise<Response>((r) => {
          answer = () => r(json({ action: "restart", stream: stream(S1, { streamKind: "hls" }) }));
        }),
    );
    const { loads } = setup(server);
    await settle();
    loads[0].failed("first");
    await settle();
    loads[0].failed("second");
    answer();
    await settle();
    expect(bodies(server, EVENTS)).toEqual([
      { kind: "client_failure", positionMs: 0, reason: "first" },
    ]);
  });

  it("releases the failed player before loading the next plan entry", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(EVENTS, json({ action: "restart", stream: stream(S1, { streamKind: "hls" }) }));
    const { loads } = setup(server);
    await settle();
    loads[0].failed("decode error");
    await settle();
    expect(loads[0].release).toHaveBeenCalledOnce();
    expect(loads[1].release).not.toHaveBeenCalled();
  });

  it("fails over a stream that shows no frame within the start window, and not one that does", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(EVENTS, json({ action: "restart", stream: stream(S1, { streamKind: "hls" }) }));
    const { v, state, loads } = setup(server);
    await settle();
    await vi.advanceTimersByTimeAsync(START_WINDOW_MS - 1);
    expect(bodies(server, EVENTS)).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(bodies(server, EVENTS)).toEqual([
      { kind: "client_failure", positionMs: 0, reason: "Playback did not start within 30 s" },
    ]);
    expect(loads).toHaveLength(2);
    state.readyState = 2;
    v.dispatchEvent(new Event("loadeddata"));
    await vi.advanceTimersByTimeAsync(2 * START_WINDOW_MS);
    expect(bodies(server, EVENTS)).toHaveLength(1);
  });

  it("draws the chosen sidecar as a shown track, SRT as WebVTT, and draws again on a restart", async () => {
    const sub = (trackId: string, more = {}) => ({
      trackId,
      language: "eng",
      format: "srt" as const,
      forced: false,
      url: `/api/v2/streams/k/0/subtitles/${trackId}.vtt`,
      ...more,
    });
    const T1 = "70000000-0000-4000-8000-000000000001";
    const T2 = "70000000-0000-4000-8000-000000000002";
    const server = new FakeServer()
      .on(
        "POST /playback/sessions",
        json(stream(S1, { sidecars: [sub(T1, { forced: true }), sub(T2)] }), 201),
      )
      .on(
        EVENTS,
        json({
          action: "restart",
          stream: stream(S1, { sidecars: [sub(T1, { forced: true, format: "webvtt" })] }),
        }),
      )
      .on(`GET /streams/k/0/subtitles/${T1}.vtt`, new Response("WEBVTT\n\nforced"))
      .on(
        `GET /streams/k/0/subtitles/${T2}.vtt`,
        new Response("1\r\n00:00:01,500 --> 00:00:02,000\r\nHi\r\n"),
      );
    const { v, loads } = setup(server);
    await settle();
    const tracks = () =>
      [...v.querySelectorAll("track")].map((t) => [t.src, t.kind, t.srclang, t.default]);
    expect(tracks()).toEqual([
      ["blob:1", "subtitles", "eng", false],
      ["blob:2", "subtitles", "eng", true],
    ]);
    expect(await blobs[1].text()).toBe("WEBVTT\n\n1\n00:00:01.500 --> 00:00:02.000\nHi\n");
    // Only a forced track: it shows.
    loads[0].failed("decode error");
    await settle();
    expect(revoked).toEqual(["blob:1", "blob:2"]);
    expect(tracks()).toEqual([["blob:3", "subtitles", "eng", true]]);
    expect(await blobs[2].text()).toBe("WEBVTT\n\nforced");
  });

  it("reports the position as the app hides, outliving the page, and stops hearing it on close", async () => {
    const kept: string[] = [];
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(`PUT /playback/sessions/${S1}/position`, none())
      .on(`DELETE /playback/sessions/${S1}`, none());
    const inner = server.fetch;
    server.fetch = (req) => {
      if (req.keepalive) kept.push(req.method);
      return inner(req);
    };
    const { state, hide, playing } = setup(server);
    await settle();
    state.currentTime = 12;
    hide.fn();
    await settle();
    expect(bodies(server, `PUT /playback/sessions/${S1}/position`)).toEqual([
      { positionMs: 12_000, paused: false },
    ]);
    expect(kept).toEqual(["PUT"]);
    await playing.close();
    expect(hide.unsubscribed).toBe(true);
  });

  it("plays in the playlist row or collection it was started in", async () => {
    const PL = "90000000-0000-4000-8000-000000000001";
    const server = new FakeServer().on("POST /playback/sessions", json(stream(S1), 201));
    setup(server, {
      start: { profileId: ADULT, itemId: ITEM, positionMs: 0, playlistId: PL, index: 3 },
    });
    setup(server, { start: { profileId: ADULT, itemId: ITEM, positionMs: 0, collectionId: PL } });
    await settle();
    expect(bodies(server, "POST /playback/sessions")).toEqual([
      { profileId: ADULT, itemId: ITEM, positionMs: 0, playlistId: PL, index: 3, snapshot: snap },
      { profileId: ADULT, itemId: ITEM, positionMs: 0, collectionId: PL, snapshot: snap },
    ]);
  });
});

describe("play's editions, outages and closing", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const ED = "e1000000-0000-4000-8000-000000000001";

  it("asks for the edition it is given", async () => {
    const server = new FakeServer().on("POST /playback/sessions", json(stream(S1), 201));
    setup(server, { start: { profileId: ADULT, itemId: ITEM, editionId: ED } });
    await settle();
    expect(bodies(server, "POST /playback/sessions")[0]).toMatchObject({ editionId: ED });
  });

  it("leaves the error card alone once a failure it could not report ends there", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(`POST /playback/sessions/${S1}/events`, new TypeError("Failed to fetch"));
    const { loads, failed } = setup(server);
    await settle();
    await vi.advanceTimersByTimeAsync(START_WINDOW_MS / 2);
    loads[0].failed("hls: networkError manifestLoadError");
    await settle();
    expect(failed).toHaveBeenCalledWith("Failed to fetch");
    await vi.advanceTimersByTimeAsync(2 * START_WINDOW_MS);
    expect(bodies(server, `POST /playback/sessions/${S1}/events`)).toHaveLength(1);
    expect(loads).toHaveLength(1);
  });

  it("ends the session where it is, outliving the page, as the app closes", async () => {
    const kept: string[] = [];
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(`DELETE /playback/sessions/${S1}`, none());
    const inner = server.fetch;
    server.fetch = (req) => {
      if (req.keepalive) kept.push(req.method);
      return inner(req);
    };
    const { state, shut, released, playing } = setup(server);
    await settle();
    state.currentTime = 33;
    shut.fn();
    await settle();
    expect(kept).toEqual(["DELETE"]);
    expect(server.sent.at(-1)!.query.get("positionMs")).toBe("33000");
    expect(released).toHaveBeenCalledOnce();
    expect(shut.unsubscribed).toBe(true);
    await playing.close();
    expect(server.keys().filter((k) => k.startsWith("DELETE"))).toHaveLength(1);
  });
});

describe("editionFor", () => {
  const ED = "e1000000-0000-4000-8000-000000000001";
  const ED2 = "e1000000-0000-4000-8000-000000000002";
  const STATE = `GET /profiles/${ADULT}/watch-state/${ITEM}`;
  const viewer = (server: FakeServer) => {
    const model = testModel(server, "token");
    model.chooseProfile(ADULT);
    return model.viewer;
  };
  const state = {
    itemId: ITEM,
    positionMs: 600_000,
    editionId: ED2,
    watched: false,
    playCount: 0,
    changedAt: "2026-12-01T00:00:00Z",
  };

  it("resumes in the edition the resume position belongs to", async () => {
    const server = new FakeServer().on(STATE, state);
    expect(await editionFor(viewer(server), ITEM, "resume", undefined)).toBe(ED2);
  });

  it("takes the edition it is given, and the default from the start, without asking", async () => {
    const server = new FakeServer().on(STATE, state);
    expect(await editionFor(viewer(server), ITEM, "resume", ED)).toBe(ED);
    expect(await editionFor(viewer(server), ITEM, "start", undefined)).toBeUndefined();
    expect(await editionFor(viewer(server), ITEM, "start", ED)).toBe(ED);
    expect(server.sent).toEqual([]);
  });

  it("takes the default edition a route names without asking", async () => {
    const server = new FakeServer().on(STATE, state);
    expect(await editionFor(viewer(server), ITEM, "resume", DEFAULT_EDITION)).toBeUndefined();
    expect(server.sent).toEqual([]);
  });

  it("plays the default when the profile has no watch state or the server cannot say", async () => {
    expect(await editionFor(viewer(new FakeServer()), ITEM, "resume", undefined)).toBeUndefined();
    const down = new FakeServer().on(STATE, new TypeError("Failed to fetch"));
    expect(await editionFor(viewer(down), ITEM, "resume", undefined)).toBeUndefined();
  });
});
