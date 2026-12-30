import type { Schemas } from "@rabbit-ears/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserPlayback } from "./browser-playback";

const made = vi.hoisted(() => [] as object[]);

vi.mock("hls.js/light", () => ({
  default: class {
    static Events = { ERROR: "hlsError", MANIFEST_PARSED: "hlsManifestParsed" };
    static isSupported = () => true;
    constructor(config: object) {
      made.push(config);
    }
    on() {}
    loadSource() {}
    attachMedia() {}
    destroy() {}
  },
}));

const BASE = "http://nas.local:8080";
const URL = `${BASE}/api/v2/streams/s/0/file`;

const stream = (more: Partial<Schemas["PlaybackStream"]> = {}) =>
  ({
    sessionId: "50000000-0000-4000-8000-000000000001",
    mediaFileId: "f0000000-0000-4000-8000-000000000001",
    entry: {
      position: 0,
      verdict: "direct_play",
      videoAction: "copy",
      audioAction: "copy",
      subtitleAction: "none",
      bad: false,
    },
    streamUrl: "/api/v2/streams/s/0/file",
    streamKind: "file",
    positionMs: 0,
    negotiated: { verdict: "direct_play", width: 1920, height: 1080, bitrate: 8_000_000 },
    rungs: [],
    sidecars: [],
    ...more,
  }) satisfies Schemas["PlaybackStream"];

beforeEach(() => {
  made.length = 0;
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});

afterEach(() => vi.unstubAllGlobals());

describe("browser playback", () => {
  it("plays HLS through the light build of hls.js the snapshot loaded", async () => {
    const p = browserPlayback();
    await p.snapshot(BASE);
    p.load(document.createElement("video"), URL, stream({ streamKind: "hls" }), () => {});
    expect(made).toHaveLength(1);
  });

  it("trims played media, and keeps the server's forward buffer by length", async () => {
    const p = browserPlayback();
    await p.snapshot(BASE);
    const video = document.createElement("video");
    p.load(video, URL, stream({ streamKind: "hls", bufferGoalSeconds: 60 }), () => {});
    p.load(video, URL, stream({ streamKind: "hls" }), () => {});
    expect(made).toEqual([
      expect.objectContaining({ backBufferLength: 30, maxBufferLength: 60, maxBufferSize: 0 }),
      expect.objectContaining({ backBufferLength: 30 }),
    ]);
  });

  it("reads the audio channels once a launch", async () => {
    let opened = 0;
    vi.stubGlobal(
      "AudioContext",
      class {
        destination = { maxChannelCount: 6 };
        constructor() {
          opened++;
        }
        close = async () => {};
      },
    );
    const p = browserPlayback();
    expect((await p.snapshot(BASE)).audioRoute.channels).toBe(6);
    expect((await p.snapshot(BASE)).audioRoute.channels).toBe(6);
    expect(opened).toBe(1);
  });

  it("lets go of a played file's resource on release", () => {
    const video = document.createElement("video");
    const srcAtLoad: (string | null)[] = [];
    vi.spyOn(video, "load").mockImplementation(() => srcAtLoad.push(video.getAttribute("src")));
    const release = browserPlayback().load(video, URL, stream(), () => {});
    expect(video.getAttribute("src")).toBe(URL);
    release();
    expect(srcAtLoad).toEqual([null]);
  });
});
