// The capability snapshot for the server's playback decision, from the slice of
// the device in Env so tests can supply a fake. Streams play through Media
// Source Extensions where the device has them, so MSE decides what decodes;
// without them the media element does. Where no fact exists the fallback errs
// toward the server converting rather than a broken play.
import type { Schemas } from "@rabbit-ears/core";

type Hdr = Schemas["HdrFormat"];
export type Snapshot = Schemas["CapabilitySnapshot"];

export interface DecodeResult {
  supported: boolean;
  powerEfficient: boolean;
  smooth: boolean;
}

export interface Env {
  /** MediaSource.isTypeSupported; undefined without Media Source Extensions. */
  isTypeSupported?: (mime: string) => boolean;
  canPlayType(mime: string): string;
  /** MediaCapabilities' decodingInfo; undefined where the device has none. */
  decodingInfo?: (cfg: MediaDecodingConfiguration) => Promise<DecodeResult>;
  /** hls.js can play here. */
  hlsViaLibrary: boolean;
  screen: { width: number; height: number };
  pixelRatio: number;
  matches(query: string): boolean;
  connection?: { type?: string; saveData?: boolean };
  /** The server's host name, as its address names it. */
  hostname: string;
  audioChannels(): number;
}

// One probe per codec profile; profile is ffprobe's name, cs the RFC 6381 string.
const PROBES = [
  { codec: "h264", profile: "Baseline", cs: "avc1.42E033", level: 51, depth: 8 },
  { codec: "h264", profile: "Constrained Baseline", cs: "avc1.42E033", level: 51, depth: 8 },
  { codec: "h264", profile: "Main", cs: "avc1.4D4033", level: 51, depth: 8 },
  { codec: "h264", profile: "High", cs: "avc1.640033", level: 51, depth: 8 },
  { codec: "hevc", profile: "Main", cs: "hvc1.1.6.L153.B0", level: 153, depth: 8 },
  { codec: "hevc", profile: "Main 10", cs: "hvc1.2.4.L153.B0", level: 153, depth: 10 },
  { codec: "vp9", profile: "Profile 0", cs: "vp09.00.50.08", level: 0, depth: 8 },
  { codec: "vp9", profile: "Profile 2", cs: "vp09.02.50.10", level: 0, depth: 10 },
  { codec: "av1", profile: "Main", cs: "av01.0.13M.10", level: 0, depth: 10 },
] as const;
const SIZES = [
  [3840, 2160],
  [1920, 1080],
  [1280, 720],
] as const;
/** What a decoder without MediaCapabilities is taken to manage: 1080p at 30 fps, in software. */
const PLAIN: DecodeResult & { size: readonly [number, number] } = {
  supported: true,
  powerEfficient: false,
  smooth: false,
  size: SIZES[1],
};
const AUDIO: Record<string, string> = {
  aac: 'audio/mp4; codecs="mp4a.40.2"',
  ac3: 'audio/mp4; codecs="ac-3"',
  eac3: 'audio/mp4; codecs="ec-3"',
  flac: 'audio/mp4; codecs="flac"',
  opus: 'audio/webm; codecs="opus"',
  mp3: "audio/mpeg",
  vorbis: 'audio/webm; codecs="vorbis"',
  alac: 'audio/mp4; codecs="alac"',
};
const CONTAINERS: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  mkv: "video/x-matroska",
  flac: "audio/flac",
  mp3: "audio/mpeg",
};
export const HLS_MIME = "application/vnd.apple.mpegurl";

/** Whether the device decodes mime: through MSE where it has it, else the media element. */
const decodes = (env: Env, mime: string) =>
  env.isTypeSupported ? env.isTypeSupported(mime) : env.canPlayType(mime) !== "";

export async function decoder(env: Env): Promise<Schemas["DecoderCapabilities"]> {
  // The server copies only to a hardware decoder within its limits, so a codec decoded
  // power-efficiently (the hardware signal) only up to some size gets two entries: in hardware
  // up to that size, and in software up to its ceiling.
  const found = new Map<string, Schemas["VideoDecoder"]>();
  const hdrDisplay = env.matches("(dynamic-range: high)");
  const { decodingInfo } = env;
  // Each profile's sizes in turn, the profiles at once; merged below in PROBES order.
  const hits = await Promise.all(
    PROBES.map(async (p) => {
      const out: { w: number; h: number; info: DecodeResult }[] = [];
      const contentType = `video/mp4; codecs="${p.cs}"`;
      if (!decodes(env, contentType)) return out;
      let software = false;
      for (const [w, h] of decodingInfo ? SIZES : [PLAIN.size]) {
        const info = decodingInfo
          ? await decodingInfo({
              type: env.isTypeSupported ? "media-source" : "file",
              video: { contentType, width: w, height: h, bitrate: 20_000_000, framerate: 60 },
            }).catch(() => undefined)
          : PLAIN;
        // Largest size first: the first hit in hardware, and in software, is this profile's ceiling there.
        if (!info?.supported || (software && !info.powerEfficient)) continue;
        out.push({ w, h, info });
        if (info.powerEfficient) break;
        software = true;
      }
      return out;
    }),
  );
  PROBES.forEach((p, k) =>
    hits[k].forEach(({ w, h, info }) => {
      const key = `${p.codec} ${info.powerEfficient}`;
      const d = found.get(key) ?? {
        codec: p.codec,
        profiles: [],
        maxLevel: 0,
        hardware: info.powerEfficient,
        maxWidth: 1,
        maxHeight: 1,
        maxFrameRate: 30,
        maxBitDepth: 8,
        hdrFormats: [] as Hdr[],
      };
      d.profiles!.push(p.profile);
      d.maxLevel = Math.max(d.maxLevel!, p.level) || undefined;
      d.maxWidth = Math.max(d.maxWidth, w);
      d.maxHeight = Math.max(d.maxHeight, h);
      d.maxFrameRate = info.smooth ? 60 : Math.max(d.maxFrameRate, 30);
      d.maxBitDepth = Math.max(d.maxBitDepth, p.depth);
      // HDR10 output needs a 10-bit decode and an HDR display.
      if (p.depth >= 10 && hdrDisplay && !d.hdrFormats!.includes("hdr10"))
        d.hdrFormats!.push("hdr10");
      found.set(key, d);
    }),
  );
  // Baseline and Constrained Baseline share a probe, so the profile set is deduplicated.
  const videoCodecs = [...found.values()].map((d) => ({
    ...d,
    profiles: [...new Set(d.profiles)],
  }));
  return {
    protocols: [
      "http",
      ...(env.hlsViaLibrary || env.canPlayType(HLS_MIME) !== "" ? (["hls"] as const) : []),
    ],
    // A plain file plays through the media element, whatever MSE takes.
    containers: Object.keys(CONTAINERS).filter((k) => env.canPlayType(CONTAINERS[k]) !== ""),
    videoCodecs,
    audioCodecs: Object.keys(AUDIO).filter((k) => decodes(env, AUDIO[k])),
    // Sidecars are drawn through <track>, which reads only WebVTT; SRT is converted.
    subtitleFormats: ["webvtt", "srt"],
  };
}

export function display(env: Env): Schemas["DisplayCapabilities"] {
  return {
    width: Math.max(1, Math.round(env.screen.width * env.pixelRatio)),
    height: Math.max(1, Math.round(env.screen.height * env.pixelRatio)),
    // No web API reports the refresh rate; 60 is the common floor.
    refreshRate: 60,
    // The platform exposes only HDR yes or no; HDR10 is the format every HDR panel takes.
    hdrFormats: env.matches("(dynamic-range: high)") ? ["hdr10"] : [],
  };
}

export function audioRoute(env: Env): Schemas["AudioRouteCapabilities"] {
  // A web runtime never exposes passthrough, so every codec is decoded to PCM.
  return { channels: Math.min(8, Math.max(1, env.audioChannels())), passthroughCodecs: [] };
}

// Whole-host match: loopback, RFC 1918 and link-local literals (IPv6 bracketed, as URL.hostname
// has it), single-label names, and the suffixes reserved for home networks.
const PRIVATE =
  /^(localhost|(127|10)(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|169\.254(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}|\[(::1|f[cd][\da-f]{2}:.*|fe[89ab][\da-f]:.*)\]|[\w-]+|.+\.(local|lan|home\.arpa|internal))\.?$/i;

export function network(env: Env): Schemas["NetworkPathCapabilities"] {
  return {
    // A server at a private address stands in for one discovered locally.
    discoveredLocally: PRIVATE.test(env.hostname),
    metered: env.connection?.type === "cellular",
    lowData: env.connection?.saveData === true,
    // A VPN is invisible to a page.
    vpn: false,
    // Always sent: the server treats a snapshot without it as a v1 client.
    auto: true,
  };
}

/** The decoder group comes from probe, which a caller keeps for the launch: it never changes. */
export async function snapshot(
  env: Env,
  probe: Promise<Schemas["DecoderCapabilities"]> = decoder(env),
): Promise<Snapshot> {
  return {
    decoder: await probe,
    display: display(env),
    audioRoute: audioRoute(env),
    network: network(env),
  };
}
