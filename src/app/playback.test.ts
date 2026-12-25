import type { Schemas } from "@rabbit-ears/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Playback } from "../platform/platform";
import { play, REPORT_MS, startAt, type PlayOptions } from "./playback";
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
  const state = { paused: true, currentTime: 0, duration: NaN, ended: false };
  for (const k of ["paused", "currentTime", "duration", "ended"] as const)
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
  const loads: { url: string; stream: Schemas["PlaybackStream"]; failed: (r: string) => void }[] =
    [];
  const released = vi.fn();
  const playback: Playback = {
    snapshot: async () => snap,
    load: (_video, url, s, failed) => {
      loads.push({ url, stream: s, failed });
      return released;
    },
  };
  const ended = vi.fn();
  const failed = vi.fn();
  const playing = play({
    api: model.api,
    base: BASE,
    playback,
    video: v,
    start: { profileId: ADULT, itemId: ITEM, positionMs: startAt("resume") },
    device: "PlayStation",
    ended,
    failed,
    ...over,
  });
  return { v, state, loads, released, ended, failed, playing };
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
    expect(server.keys().filter((k) => k !== "POST /playback/sessions")).toEqual([
      `DELETE /playback/sessions/${S1}`,
    ]);
    expect(server.sent[1].query.get("positionMs")).toBe("1500000");
  });

  it("ends a session that started after the player closed, unplayed", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(`DELETE /playback/sessions/${S1}`, none());
    const { loads, playing } = setup(server);
    await playing.close();
    await settle();
    expect(loads).toEqual([]);
    expect(server.keys()).toEqual(["POST /playback/sessions", `DELETE /playback/sessions/${S1}`]);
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
