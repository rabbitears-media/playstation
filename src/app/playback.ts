// One playback session against the server, as the web client's, trimmed to
// items: started with the device's snapshot, its position reported every
// REPORT_MS while playing and as it pauses, ended with the final position. A
// player failure walks the server's plan, and a session the server ended
// starts again where the player is.
import { ApiError, ok, serverUrl, type Api, type Schemas } from "@rabbit-ears/core";
import type { Playback } from "../platform/platform";

type Stream = Schemas["PlaybackStream"];
type Update = Schemas["PlaybackUpdate"];

export const REPORT_MS = 5000;

const whole = (ms: number) => Math.max(0, Math.round(ms));

/** The start position a play asks for: none resumes from the profile's watch state. */
export const startAt = (from: string | undefined) => (from === "resume" ? undefined : 0);

export interface Start {
  profileId: string;
  itemId: string;
  /** Absent resumes from the profile's watch state. */
  positionMs?: number;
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
          positionMs,
          snapshot: await this.o.snapshot(),
        },
      }),
    );
    return this.stream;
  }

  private get path() {
    return { params: { path: { sessionId: this.stream!.sessionId } } };
  }

  /** Answers the HTTP status, 404 once the server has ended the session. */
  async position(positionMs: number, paused = false): Promise<number> {
    const { response } = await this.api.PUT("/playback/sessions/{sessionId}/position", {
      ...this.path,
      body: { positionMs: whole(positionMs), paused },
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

  async end(positionMs?: number) {
    if (!this.stream) return;
    await this.api.DELETE("/playback/sessions/{sessionId}", {
      params: {
        path: { sessionId: this.stream.sessionId },
        query: positionMs === undefined ? {} : { positionMs: whole(positionMs) },
      },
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
  /** The title played to its end; its session has ended. */
  ended(): void;
  /** Nothing plays; message says why. */
  failed(message: string): void;
}

export interface Playing {
  /** Ends the session at the player's position and releases the player. */
  close(): Promise<void>;
}

/** Plays o.start on o.video in a session of its own until closed. */
export function play(o: PlayOptions): Playing {
  const { video } = o;
  const s = new PlaybackSession(o.api, {
    ...o.start,
    snapshot: () => o.playback.snapshot(o.base),
  });
  let release = () => {};
  let closed = false;
  // The title played to its end and the session ended there.
  let finished = false;
  // Handling a failure or a restart, whose own pauses and plays are not the viewer's.
  let busy = false;
  let pauseReported = false;
  // Where the stream starts, until the element has moved there: it reads 0 before, and a report
  // of that 0 would erase the resume point.
  let startMs: number | undefined;
  const here = () => startMs ?? video.currentTime * 1000;
  const off = new AbortController();
  const on = (e: string, fn: () => void) => video.addEventListener(e, fn, { signal: off.signal });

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

  const attach = (stream: Stream) => {
    release();
    release = () => {};
    const url = serverUrl(o.base, stream.streamUrl);
    if (!url) return say(new Error("The stream is not on this server."));
    startMs = stream.positionMs > 0 ? stream.positionMs : undefined;
    release = o.playback.load(video, url, stream, (reason) => void fail(reason));
    void video.play().catch(() => {});
  };

  // Closed while the server was starting it: the session ends unplayed.
  const restarted = (stream: Stream) => (closed ? void s.end().catch(() => {}) : attach(stream));

  async function fail(reason: string) {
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

  const moved = () => video.currentTime > 0 && (startMs = undefined);
  on("timeupdate", moved);
  on("seeked", moved);
  // A pause is reported once, as it pauses, so the watch state stays still while paused.
  on("pause", () => {
    if (busy || closed || finished || video.ended) return;
    pauseReported = true;
    void s.position(here(), true).catch(() => {});
  });
  on("play", async () => {
    if (!pauseReported || busy || closed) return;
    pauseReported = false;
    busy = true;
    const u = await s.resumed(here()).catch((e) => void say(e));
    busy = false;
    if (u) restarted(u.stream);
  });
  on("ended", async () => {
    if (closed || finished) return;
    finished = true;
    clearInterval(timer);
    const at = Number.isFinite(video.duration) ? video.duration * 1000 : here();
    await s.end(at).catch(() => {});
    if (!closed) o.ended();
  });
  const timer = setInterval(() => {
    if (!video.paused && !busy && !closed && !finished) void s.position(here()).catch(() => {});
  }, REPORT_MS);

  s.start().then(restarted, say);

  return {
    async close() {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      off.abort();
      const at = here();
      video.pause();
      release();
      if (!finished) await s.end(at).catch(() => {});
    },
  };
}
