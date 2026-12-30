import { describe, expect, it, vi } from "vitest";
import { PATIENCE } from "./mismatch";
import { candidates, findServer, parseAddress } from "./server";
import { FakeServer, health, json } from "./test-server";

describe("parseAddress", () => {
  it("tidies a typed address to a host and a port other than TLS's own", () => {
    expect(parseAddress(" Media.Example.com ")).toEqual({ host: "media.example.com" });
    expect(parseAddress("http://10.0.0.7:8477/web?x")).toEqual({ host: "10.0.0.7", port: 8477 });
    expect(parseAddress("https://media.example.com:443")).toEqual({ host: "media.example.com" });
    expect(parseAddress("[fe80::1]:8000")).toEqual({ host: "[fe80::1]", port: 8000 });
  });

  it("refuses what is no address", () => {
    for (const bad of ["", "two words", "ftp://x", "host:99999", "host:0", "-x.example.com", "x."])
      expect(parseAddress(bad)).toBeUndefined();
  });
});

describe("candidates", () => {
  it("asks TLS first, then plain http at the server's port", () => {
    expect(candidates({ host: "nas.local" })).toEqual([
      { base: "https://nas.local", encrypted: true },
      { base: "http://nas.local:8477", encrypted: false },
    ]);
  });

  it("keeps a typed port for both, and plain http at 80 only when typed", () => {
    expect(candidates({ host: "nas.local", port: 9000 }).map((c) => c.base)).toEqual([
      "https://nas.local:9000",
      "http://nas.local:9000",
    ]);
    expect(candidates({ host: "nas.local", port: 80 }).map((c) => c.base)).toEqual([
      "https://nas.local:80",
      "http://nas.local",
    ]);
  });
});

describe("findServer", () => {
  it("takes TLS when it answers, without asking plain http", async () => {
    const server = new FakeServer().on("GET /health", health);
    expect(await findServer("Media.example.com", server.fetch)).toEqual({
      base: "https://media.example.com",
      encrypted: true,
      health,
    });
    expect(server.sent.map((s) => s.url)).toEqual(["https://media.example.com/api/v2/health"]);
  });

  it("finds a server answering only plain http, unencrypted", async () => {
    const urls: string[] = [];
    const found = await findServer("nas.local", async (req) => {
      urls.push(req.url);
      if (req.url.startsWith("https:")) throw new TypeError("Failed to fetch");
      return json(health);
    });
    expect(found).toEqual({ base: "http://nas.local:8477", encrypted: false, health });
    expect(urls).toEqual([
      "https://nas.local/api/v2/health",
      "http://nas.local:8477/api/v2/health",
    ]);
  });

  it("gives up on a candidate that does not answer within PATIENCE, aborting it, and asks the next", async () => {
    vi.useFakeTimers();
    try {
      const aborted: string[] = [];
      const urls: string[] = [];
      const found = findServer(
        "nas.local",
        (req) =>
          new Promise<Response>((resolve, reject) => {
            urls.push(req.url);
            if (req.url.startsWith("http:")) return resolve(json(health));
            req.signal.addEventListener("abort", () => {
              aborted.push(req.url);
              reject(new DOMException("aborted", "AbortError"));
            });
          }),
      );
      await vi.advanceTimersByTimeAsync(PATIENCE - 1);
      expect(urls).toEqual(["https://nas.local/api/v2/health"]);
      await vi.advanceTimersByTimeAsync(1);
      expect(await found).toEqual({ base: "http://nas.local:8477", encrypted: false, health });
      expect(aborted).toEqual(["https://nas.local/api/v2/health"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("passes over what answers but is no Rabbit Ears server", async () => {
    const found = await findServer("nas.local", async (req) =>
      req.url.startsWith("https:")
        ? new Response("<html></html>", { headers: { "Content-Type": "text/html" } })
        : json(health),
    );
    expect(found.base).toBe("http://nas.local:8477");
    await expect(findServer("nas.local", async () => json({ status: "starting" }))).rejects.toThrow(
      "No Rabbit Ears server answered at nas.local.",
    );
  });

  it("says so when nothing answers or the address is none", async () => {
    const down = async () => {
      throw new TypeError("Failed to fetch");
    };
    await expect(findServer(" nas.local ", down)).rejects.toThrow(
      "No Rabbit Ears server answered at nas.local.",
    );
    await expect(findServer("two words", down)).rejects.toThrow("That isn’t a server address.");
  });
});
