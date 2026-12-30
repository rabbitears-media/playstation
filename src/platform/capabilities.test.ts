import { describe, expect, it } from "vitest";
import { decoder, display, network, snapshot, type Env } from "./capabilities";

const env = (over: Partial<Env> = {}): Env => ({
  isTypeSupported: (m) => /avc1|mp4a/.test(m),
  canPlayType: (m) => (/^video\/(mp4|webm)|mp4a|audio\/mpeg/.test(m) ? "probably" : ""),
  // H.264 in hardware up to 4K.
  decodingInfo: async (cfg) => {
    const h264 = cfg.video!.contentType.includes("avc1");
    return { supported: h264, powerEfficient: h264, smooth: true };
  },
  hlsViaLibrary: true,
  screen: { width: 1920, height: 1080 },
  pixelRatio: 1,
  matches: () => false,
  hostname: "media.example.com",
  audioChannels: () => 2,
  ...over,
});

describe("decoder group", () => {
  it("reports an H.264-only browser's codec in hardware, and HLS through the library", async () => {
    const d = await decoder(env());
    expect(d.videoCodecs).toEqual([
      {
        codec: "h264",
        profiles: ["Baseline", "Constrained Baseline", "Main", "High"],
        maxLevel: 51,
        hardware: true,
        maxWidth: 3840,
        maxHeight: 2160,
        maxFrameRate: 60,
        maxBitDepth: 8,
        hdrFormats: [],
      },
    ]);
    expect(d.protocols).toEqual(["http", "hls"]);
    expect(d.audioCodecs).toEqual(["aac"]);
    expect(d.containers).toEqual(["mp4", "webm", "mp3"]);
  });

  it("leaves out a codec MSE refuses, whatever MediaCapabilities says", async () => {
    const d = await decoder(
      env({ decodingInfo: async () => ({ supported: true, powerEfficient: true, smooth: true }) }),
    );
    expect(d.videoCodecs.map((c) => c.codec)).toEqual(["h264"]);
  });

  it("reports HEVC with HDR10 for a 10-bit decode on an HDR display", async () => {
    const hevc = env({
      isTypeSupported: (m) => /avc1|hvc1|mp4a|ec-3/.test(m),
      // HEVC in hardware up to 1080p, in software above.
      decodingInfo: async (cfg) => {
        const v = cfg.video!;
        const hw = v.contentType.includes("avc1") || v.width <= 1920;
        return { supported: /avc1|hvc1/.test(v.contentType), powerEfficient: hw, smooth: true };
      },
      matches: (q) => q === "(dynamic-range: high)",
    });
    const d = await decoder(hevc);
    expect(d.videoCodecs.filter((c) => c.codec === "hevc")).toEqual([
      expect.objectContaining({
        hardware: false,
        profiles: ["Main", "Main 10"],
        maxWidth: 3840,
        maxBitDepth: 10,
        hdrFormats: ["hdr10"],
      }),
      expect.objectContaining({
        hardware: true,
        profiles: ["Main", "Main 10"],
        maxWidth: 1920,
        maxHeight: 1080,
        maxLevel: 153,
        hdrFormats: ["hdr10"],
      }),
    ]);
    expect(d.audioCodecs).toEqual(["aac", "eac3"]);
    const sdr = await decoder({ ...hevc, matches: () => false });
    expect(sdr.videoCodecs.every((c) => !c.hdrFormats?.length)).toBe(true);
  });

  it("asks the media element without MSE, and names HLS only when it plays it natively", async () => {
    const plain = env({ isTypeSupported: undefined, hlsViaLibrary: false });
    const d = await decoder(plain);
    expect(d.protocols).toEqual(["http"]);
    expect(d.videoCodecs.map((c) => c.codec)).toEqual(["h264"]);
    expect(d.audioCodecs).toEqual(["aac", "mp3"]);
    const native = await decoder({
      ...plain,
      canPlayType: (m) => (m === "application/vnd.apple.mpegurl" ? "maybe" : plain.canPlayType(m)),
    });
    expect(native.protocols).toEqual(["http", "hls"]);
  });

  it("probes the codec profiles concurrently", async () => {
    const asked: string[] = [];
    let answer!: () => void;
    const held = new Promise<void>((r) => (answer = r));
    const d = decoder(
      env({
        isTypeSupported: () => true,
        decodingInfo: async (cfg) => {
          asked.push(cfg.video!.contentType);
          await held;
          return { supported: true, powerEfficient: true, smooth: true };
        },
      }),
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(asked).toHaveLength(9);
    answer();
    expect((await d).videoCodecs.map((c) => c.codec)).toEqual(["h264", "hevc", "vp9", "av1"]);
  });

  it("takes a decoder with no hardware signal as 1080p at 30 fps in software", async () => {
    const d = await decoder(env({ decodingInfo: undefined }));
    expect(d.videoCodecs).toEqual([
      expect.objectContaining({
        codec: "h264",
        hardware: false,
        maxWidth: 1920,
        maxHeight: 1080,
        maxFrameRate: 30,
      }),
    ]);
  });
});

describe("other groups", () => {
  it("scales the display by pixel ratio", () => {
    expect(display(env({ screen: { width: 960, height: 540 }, pixelRatio: 2 }))).toEqual({
      width: 1920,
      height: 1080,
      refreshRate: 60,
      hdrFormats: [],
    });
  });

  it.each([
    ["192.168.1.20", true],
    ["nas.local", true],
    ["media", true],
    ["media.example.com", false],
    ["10.example.com", false],
  ])("counts the server at %s as local: %s", (hostname, local) => {
    expect(network(env({ hostname })).discoveredLocally).toBe(local);
  });

  it("builds every group, and keeps the decoder group it is handed", async () => {
    const probe = decoder(env());
    const s = await snapshot(env({ isTypeSupported: () => false }), probe);
    expect(s.decoder).toBe(await probe);
    expect(s.audioRoute).toEqual({ channels: 2, passthroughCodecs: [] });
    expect(s.network).toEqual({
      discoveredLocally: false,
      metered: false,
      lowData: false,
      vpn: false,
      auto: true,
    });
  });
});
