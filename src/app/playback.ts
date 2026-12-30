// One playback session against the server, as the web client's, trimmed to
// items: started with the device's snapshot, its position reported every
// REPORT_MS while playing and as it pauses, ended with the final position. A
// player failure, or a stream that shows no frame within START_WINDOW_MS,
// walks the server's plan, and a session the server ended starts again where
// the player is. Text subtitles are the stream's sidecars, drawn as <track>s.
// Skip Intro and Skip Credits follow the file's segments by the profile's
// modes, as the web player does; this app has no Watch together.
import { ApiError, ok, serverUrl, type Api, type Schemas } from "@rabbit-ears/core";
import { watchState, type ViewerCtx } from "@rabbit-ears/core/data";
import { language } from "@rabbit-ears/core/format";
import { Skips, skipTo, type Segment, type SkipMode } from "@rabbit-ears/core/segments";
import type { Lifecycle, Playback } from "../platform/platform";
import { DEFAULT_EDITION } from "./play-key";

type Stream = Schemas["PlaybackStream"];
type Update = Schemas["PlaybackUpdate"];

export const REPORT_MS = 5000;
/** How long a stream may go without a frame before it counts as failed, as on the web. */
export const START_WINDOW_MS = 30_000;

const whole = (ms: number) => Math.max(0, Math.round(ms));

/** The start position a play asks for: none resumes from the profile's watch state. */
export const startAt = (from: string | undefined) => (from === "resume" ? undefined : 0);

/**
 * The edition a play asks for: edition when given (DEFAULT_EDITION names the default's), else,
 * resuming, the one the profile's resume position belongs to, since the server resumes only in
 * that edition, asked of the server only here; undefined plays the default.
 */
export async function editionFor(
  ctx: ViewerCtx,
  itemId: string,
  from: string | undefined,
  edition: string | undefined,
): Promise<string | undefined> {
  if (edition === DEFAULT_EDITION) return undefined;
  if (edition || from !== "resume") return edition;
  return (await watchState(ctx, itemId).catch(() => undefined))?.editionId;
}

/** SRT to WebVTT, since <track> reads only the latter. */
export const srtToVtt = (srt: string) =>
  "WEBVTT\n\n" + srt.replace(/\r/g, "").replace(/(\d\d:\d\d:\d\d),(\d{3})/g, "$1.$2");

export interface Start {
  profileId: string;
  itemId: string;
  /** Absent resumes from the profile's watch state. */
  positionMs?: number;
  /** Absent plays the default edition. */
  editionId?: string;
  /** A playlist the item plays from, with index, its play-order row; this moves its progress. */
  playlistId?: string;
  index?: number;
  /** A collection the movie plays in, which moves the profile's progress through it. */
  collectionId?: string;
  snapshot: () => Promise<Schemas["CapabilitySnapshot"]>;
}

export class PlaybackSession {
  stream?: Stream;
  // Set by starting again after the server ended the session; an answer from the new one clears it.
  private again = false;

  constructor(
    private api: Api,
    private o: Start,
  ) {}

  async start(positionMs = this.o.positionMs): Promise<Stream> {
    this.stream = await ok(
      this.api.POST("/playback/sessions", {
        body: {
          profileId: this.o.profileId,
          itemId: this.o.itemId,
          editionId: this.o.editionId,
          positionMs,
          playlistId: this.o.playlistId,
          index: this.o.playlistId ? this.o.index : undefined,
          collectionId: this.o.collectionId,
          snapshot: await this.o.snapshot(),
        },
      }),
    );
    return this.stream;
  }

  private get path() {
    return { params: { path: { sessionId: this.stream!.sessionId } } };
  }

  /** Answers the HTTP status, 404 once the server has ended the session; keepalive outlives the page. */
  async position(positionMs: number, paused = false, keepalive = false): Promise<number> {
    const { response } = await this.api.PUT("/playback/sessions/{sessionId}/position", {
      ...this.path,
      body: { positionMs: whole(positionMs), paused },
      keepalive,
    });
    if (response.ok) this.again = false;
    return response.status;
  }

  /** Playing again after a pause: a session the server ended meanwhile starts again at positionMs. */
  async resumed(positionMs: number): Promise<Update | undefined> {
    const status = await this.position(positionMs).catch(() => undefined);
    return status === 404 && !this.again ? this.restart(positionMs) : undefined;
  }

  /**
   * The player failed: the server marks the entry bad and answers the next; undefined when the
   * plan has none left. A session the server ended starts again at positionMs, once until the new
   * one answers.
   */
  async failed(positionMs: number, reason: string): Promise<Update | undefined> {
    try {
      const u = await ok(
        this.api.POST("/playback/sessions/{sessionId}/events", {
          ...this.path,
          body: {
            kind: "client_failure",
            positionMs: whole(positionMs),
            reason: reason.slice(0, 500),
          },
        }),
      );
      this.stream = u.stream;
      return u;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) return undefined;
      if (!(e instanceof ApiError) || e.status !== 404 || this.again) throw e;
      return this.restart(positionMs);
    }
  }

  private async restart(positionMs: number): Promise<Update> {
    this.again = true;
    return { action: "restart", stream: await this.start(whole(positionMs)) };
  }

  /** keepalive outlives the page. */
  async end(positionMs?: number, keepalive = false) {
    if (!this.stream) return;
    await this.api.DELETE("/playback/sessions/{sessionId}", {
      params: {
        path: { sessionId: this.stream.sessionId },
        query: positionMs === undefined ? {} : { positionMs: whole(positionMs) },
      },
      keepalive,
    });
  }
}

export interface PlayOptions {
  api: Api;
  /** The server's origin, which every stream path joins. */
  base: string;
  playback: Playback;
  video: HTMLVideoElement;
  start: Omit<Start, "snapshot">;
  /** The device's name in "This title can’t play on this PlayStation." */
  device: string;
  /** What the profile's player does in a segment of kind. */
  skipMode(kind: Segment["kind"]): SkipMode;
  /** The segment whose Skip control shows now, or none. */
  segment(s: Segment | undefined): void;
  /** The title played to its end; its session has ended. */
  ended(): void;
  /** Nothing plays; message says why. */
  failed(message: string): void;
  /** The app going to the background, when the position is reported. */
  onHide: Lifecycle["onHide"];
  /** The app closing, when the session ends. */
  onClose: Lifecycle["onClose"];
  /** Reads the sidecars; the global fetch when absent. */
  fetch?: (req: Request) => Promise<Response>;
}

export interface Playing {
  /** Ends the session at the player's position and releases the player. */
  close(): Promise<void>;
  /** The viewer's own seek, to ms: a segment it lands in shows its Skip control, and auto leaves it. */
  seek(ms: number): void;
  /** Skips the segment whose Skip control shows. */
  skipSegment(): void;
}

/** Plays o.start on o.video in a session of its own until closed. */
export function play(o: PlayOptions): Playing {
  const { video } = o;
  const s = new PlaybackSession(o.api, {
    ...o.start,
    snapshot: () => o.playback.snapshot(o.base),
  });
  const get = o.fetch ?? ((req: Request) => fetch(req));
  let release = () => {};
  // Bumped by every attach; sidecars read for an older one are dropped.
  let gen = 0;
  let tracks: HTMLTrackElement[] = [];
  let startTimer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  // The title played to its end and the session ended there.
  let finished = false;
  // Handling a failure or a restart, whose own pauses and plays are not the viewer's.
  let busy = false;
  // The first failure raised while a resume is asked, taken up if the resume does not restart.
  let resuming = false;
  let deferred: string | undefined;
  let pauseReported = false;
  // Where the stream starts, until the element has moved there: it reads 0 before, and a report
  // of that 0 would erase the resume point.
  let startMs: number | undefined;
  const here = () => startMs ?? video.currentTime * 1000;
  const off = new AbortController();
  const on = (e: string, fn: () => void) => video.addEventListener(e, fn, { signal: off.signal });
  // The item's files, read alongside the session's start; until then none has segments.
  let files: Schemas["MediaFile"][] = [];
  let skips: Skips | undefined;
  let skipsFor: string | undefined;
  let showing: Segment | undefined;

  const say = (e: unknown) => {
    if (closed) return;
    o.failed(
      e instanceof ApiError && e.status === 409
        ? `This title can’t play on this ${o.device}.`
        : e instanceof Error
          ? e.message
          : String(e),
    );
  };

  const dropTracks = () => {
    tracks.forEach((t) => (URL.revokeObjectURL(t.src), t.remove()));
    tracks = [];
  };
  const unload = () => {
    gen++;
    clearTimeout(startTimer);
    dropTracks();
    release();
    release = () => {};
  };

  const attach = (stream: Stream) => {
    unload();
    const url = serverUrl(o.base, stream.streamUrl);
    if (!url) return say(new Error("The stream is not on this server."));
    startMs = stream.positionMs > 0 ? stream.positionMs : undefined;
    release = o.playback.load(video, url, stream, (reason) => void fail(reason));
    startTimer = setTimeout(() => {
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA)
        void fail(`Playback did not start within ${START_WINDOW_MS / 1000} s`);
    }, START_WINDOW_MS);
    void video.play().catch(() => {});
    void sidecars(stream, gen);
  };

  /**
   * Draws the stream's sidecars, the chosen track shown, else the forced one the server picks
   * when the profile has no subtitle language. Each is read into a blob URL, so a <track> needs no
   * CORS; one that cannot be read is left out.
   */
  async function sidecars(stream: Stream, mine: number) {
    const shown = stream.sidecars.find((sc) => !sc.forced) ?? stream.sidecars[0];
    const made: HTMLTrackElement[] = [];
    for (const sc of stream.sidecars) {
      const url = serverUrl(o.base, sc.url);
      const text =
        url &&
        (await get(new Request(url))
          .then((r) => (r.ok ? r.text() : undefined))
          .catch(() => undefined));
      if (text === undefined) continue;
      const tr = document.createElement("track");
      tr.kind = "subtitles";
      tr.src = URL.createObjectURL(
        new Blob([sc.format === "srt" ? srtToVtt(text) : text], { type: "text/vtt" }),
      );
      tr.srclang = sc.language ?? "";
      tr.label = sc.title || (sc.language ? language(sc.language) : "Subtitles");
      tr.default = sc === shown;
      made.push(tr);
    }
    if (mine !== gen || closed) return made.forEach((t) => URL.revokeObjectURL(t.src));
    video.append(...made);
    tracks = made;
    for (const t of made) if (t.track) t.track.mode = t.default ? "showing" : "hidden";
  }

  // Closed while the server was starting it: the session ends unplayed.
  const restarted = (stream: Stream) => (closed ? void s.end().catch(() => {}) : attach(stream));

  async function fail(reason: string) {
    // Whatever this failure comes to, the start window that may have raised it is over.
    clearTimeout(startTimer);
    if (resuming) deferred ??= reason;
    if (busy || closed || finished) return;
    busy = true;
    try {
      const u = await s.failed(here(), reason);
      if (!u) say(new ApiError(reason, 409));
      else if (u.action === "restart") restarted(u.stream);
    } catch (e) {
      say(e);
    }
    busy = false;
  }

  const fileOf = () => files.find((f) => f.id === s.stream?.mediaFileId);
  const durationMs = () =>
    Number.isFinite(video.duration) ? video.duration * 1000 : (fileOf()?.durationMs ?? 0);
  // One Skips per file, so a plan that moves to another file follows that file's segments.
  const skipsNow = () => {
    const id = s.stream?.mediaFileId;
    if (!skips || skipsFor !== id) {
      skips = new Skips(fileOf()?.segments ?? [], o.skipMode, () => false);
      skipsFor = id;
    }
    return skips;
  };
  const show = (seg: Segment | undefined) => {
    if (seg?.id === showing?.id) return;
    showing = seg;
    o.segment(seg);
  };
  const skipSegment = (seg: Segment) => (video.currentTime = skipTo(seg, durationMs()) / 1000);
  const atSegment = () => {
    // The element reads 0 until it has moved to where the stream starts.
    if (closed || finished || startMs !== undefined) return;
    const { show: shown, skip } = skipsNow().at(video.currentTime * 1000, durationMs());
    show(shown);
    if (skip) skipSegment(skip);
  };

  const moved = () => video.currentTime > 0 && (startMs = undefined);
  on("loadeddata", () => clearTimeout(startTimer));
  on("timeupdate", moved);
  on("seeked", moved);
  on("timeupdate", atSegment);
  // A pause is reported once, as it pauses, so the watch state stays still while paused.
  on("pause", () => {
    if (busy || closed || finished || video.ended) return;
    pauseReported = true;
    void s.position(here(), true).catch(() => {});
  });
  on("play", async () => {
    if (!pauseReported || busy || closed) return;
    pauseReported = false;
    busy = resuming = true;
    let failed = false;
    const u = await s.resumed(here()).catch((e) => {
      failed = true;
      say(e);
    });
    busy = resuming = false;
    const reason = deferred;
    deferred = undefined;
    if (u) restarted(u.stream);
    else if (reason && !failed && !closed && !finished) void fail(reason);
  });
  on("ended", async () => {
    if (closed || finished) return;
    finished = true;
    show(undefined);
    clearInterval(timer);
    const at = Number.isFinite(video.duration) ? video.duration * 1000 : here();
    await s.end(at).catch(() => {});
    if (!closed) o.ended();
  });
  const timer = setInterval(() => {
    if (!video.paused && !busy && !closed && !finished) void s.position(here()).catch(() => {});
  }, REPORT_MS);

  // What is reported as the app hides: it may not come back to report again.
  const unhide = o.onHide(() => {
    if (s.stream && !busy && !closed && !finished)
      void s.position(here(), video.paused, true).catch(() => {});
  });

  async function close(keepalive: boolean) {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    off.abort();
    unhide();
    unclose();
    const at = here();
    video.pause();
    unload();
    if (!finished) await s.end(at, keepalive).catch(() => {});
  }
  const unclose = o.onClose(() => void close(true));

  s.start().then(restarted, say);
  o.api
    .GET("/media-files", { params: { query: { itemId: o.start.itemId } } })
    .then(({ data }) => {
      files = data?.items ?? [];
      skips = undefined;
    })
    .catch(() => {});

  return {
    close: () => close(false),
    seek: (ms) => {
      skipsNow().seeked(ms);
      video.currentTime = ms / 1000;
    },
    skipSegment: () => showing && skipSegment(showing),
  };
}
