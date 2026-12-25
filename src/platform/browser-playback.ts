// Playback in a browser: the capability snapshot read from the DOM, and the
// server's streams on a <video>, HLS through hls.js over Media Source
// Extensions where they exist, else the element's own player.
import { levelIndex } from "@rabbit-ears/core/quality";
import Hls from "hls.js";
import { decoder, snapshot, type Env } from "./capabilities";
import type { Playback } from "./platform";

type NavConn = { type?: string; saveData?: boolean };

export function browserEnv(base: string): Env {
  const video = document.createElement("video");
  const MS = globalThis.MediaSource as typeof MediaSource | undefined;
  const caps = navigator.mediaCapabilities as MediaCapabilities | undefined;
  return {
    isTypeSupported: MS && ((m) => MS.isTypeSupported(m)),
    canPlayType: (m) => video.canPlayType(m),
    decodingInfo: caps && ((cfg) => caps.decodingInfo(cfg)),
    hlsViaLibrary: Hls.isSupported(),
    screen: { width: screen.width, height: screen.height },
    pixelRatio: window.devicePixelRatio || 1,
    matches: (q) => window.matchMedia(q).matches,
    connection: (navigator as unknown as { connection?: NavConn }).connection,
    hostname: new URL(base).hostname,
    audioChannels: () => {
      try {
        const ctx = new AudioContext();
        const n = ctx.destination.maxChannelCount;
        void ctx.close();
        return n || 2;
      } catch {
        return 2;
      }
    },
  };
}

export function browserPlayback(): Playback {
  // Group A is probed once per launch.
  let probe: ReturnType<typeof decoder> | undefined;
  return {
    snapshot: (base) => {
      const env = browserEnv(base);
      probe ??= decoder(env);
      return snapshot(env, probe);
    },
    load: (video, url, stream, failed) => {
      const start = stream.positionMs / 1000;
      const seek = () => (video.currentTime = start);
      let hls: Hls | undefined;
      if (stream.streamKind === "hls" && Hls.isSupported()) {
        // The server runs one encoder per session and a request for another rung takes it over,
        // so there is no bandwidth probe on the lowest rung, and loading waits for the
        // negotiated rung to be chosen. The forward buffer is the server's goal by length alone.
        const goal = stream.bufferGoalSeconds;
        const x = new Hls({
          startPosition: start,
          autoStartLoad: false,
          testBandwidth: false,
          ...(goal ? { maxBufferLength: goal, maxBufferSize: 0 } : {}),
        });
        hls = x;
        x.on(Hls.Events.ERROR, (_e, d) => d.fatal && failed(`hls: ${d.type} ${d.details}`));
        x.on(Hls.Events.MANIFEST_PARSED, (_e, d) => {
          const i = levelIndex(d.levels, stream);
          x.startLevel = i;
          if (!stream.auto && i >= 0) x.loadLevel = i;
          x.startLoad(start);
        });
        x.loadSource(url);
        x.attachMedia(video);
      } else {
        video.src = url;
        if (start > 0) video.addEventListener("loadedmetadata", seek, { once: true });
      }
      const onError = () => failed(video.error?.message || "media error");
      video.addEventListener("error", onError);
      return () => {
        video.removeEventListener("error", onError);
        video.removeEventListener("loadedmetadata", seek);
        hls?.destroy();
        video.removeAttribute("src");
      };
    },
  };
}
