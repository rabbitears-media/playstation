import { ApiError, createApi, API_BASE } from "@rabbit-ears/core";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { serverMismatch } from "./mismatch";
import { linkAddress, linked, linkStatus, runLink, signInProblem, type LinkState } from "./link";
import {
  account,
  ADULT,
  BASE,
  failure,
  FakeServer,
  health,
  json,
  me,
  none,
  testModel,
} from "./test-server";

const LINK = "c0000000-0000-4000-8000-000000000005";
const created = {
  id: LINK,
  code: "ABCD-EFGH",
  link: "/link?code=ABCD-EFGH",
  expiresAt: "2026-12-25T06:10:00Z",
  pollToken: "t/1",
};
const poll = (status: string, extra = {}) => ({ status, expiresAt: created.expiresAt, ...extra });
const signIn = { token: "device-token", me: me([account(ADULT, "Ana")]) };

/** Runs a link against server until it ends, or until `polls` polls when it would not. */
function link(server: FakeServer, polls = 10) {
  const states: LinkState[] = [];
  let slept = 0;
  return new Promise<{ states: LinkState[]; slept: number }>((done) => {
    const stop = runLink({
      api: createApi({ baseUrl: BASE + API_BASE, fetch: server.fetch }),
      base: BASE,
      deviceName: "PlayStation",
      platform: "web",
      mismatch: (refusal) => serverMismatch(BASE, server.fetch, refusal),
      sleep: async (ms) => {
        vi.setSystemTime(Date.now() + ms);
        slept += ms;
        if (slept > polls * ms) {
          stop();
          done({ states, slept });
        }
      },
      onState: (s) => {
        states.push(s);
        if (!["starting", "waiting"].includes(s.kind)) done({ states, slept });
      },
    });
  });
}

describe("runLink", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse(created.expiresAt) - 600_000);
  });
  afterEach(() => vi.useRealTimers());

  it("shows the code and its QR image, keeps waiting through a pending, an error and no answer, and signs in once approved", async () => {
    const server = new FakeServer()
      .on("POST /device-links", json(created, 201))
      .on(
        `GET /device-links/${LINK}`,
        poll("pending"),
        failure(502, "bad_gateway", "Bad gateway."),
        new TypeError("Failed to fetch"),
        poll("approved", { signIn }),
      );
    const { states, slept } = await link(server);
    expect(states.map((s) => s.kind)).toEqual(["starting", "waiting", "approved"]);
    expect(states[1]).toEqual({
      kind: "waiting",
      link: created,
      qr: `${BASE}/api/v2/device-links/${LINK}/qr?token=t%2F1`,
    });
    expect(states[2]).toEqual({ kind: "approved", signIn });
    expect(slept).toBe(4 * 5000);
    expect(server.sent[0]).toMatchObject({
      key: "POST /device-links",
      body: { deviceName: "PlayStation", platform: "web" },
      auth: null,
    });
    expect(server.sent.slice(1).map((s) => [s.key, s.query.get("token")])).toEqual(
      Array(4).fill([`GET /device-links/${LINK}`, "t/1"]),
    );
  });

  it("ends turned down when denied", async () => {
    const server = new FakeServer()
      .on("POST /device-links", json(created, 201))
      .on(`GET /device-links/${LINK}`, poll("pending"), poll("denied"));
    expect((await link(server)).states.map((s) => s.kind)).toEqual([
      "starting",
      "waiting",
      "denied",
    ]);
  });

  it("ends expired when the code expires, or when the link is gone", async () => {
    for (const answer of [poll("expired"), failure(404, "not_found", "Not found.")]) {
      const server = new FakeServer()
        .on("POST /device-links", json(created, 201))
        .on(`GET /device-links/${LINK}`, answer);
      expect((await link(server)).states.map((s) => s.kind)).toEqual([
        "starting",
        "waiting",
        "expired",
      ]);
    }
  });

  it("ends expired once the code's time has passed, though the server never answers", async () => {
    const server = new FakeServer()
      .on("POST /device-links", json(created, 201))
      .on(`GET /device-links/${LINK}`, new TypeError("Failed to fetch"));
    const { states, slept } = await link(server, 1000);
    expect(states.map((s) => s.kind)).toEqual(["starting", "waiting", "expired"]);
    expect(slept).toBe(600_000);
  });

  it("keeps polling an unreachable server", async () => {
    const server = new FakeServer()
      .on("POST /device-links", json(created, 201))
      .on(`GET /device-links/${LINK}`, new TypeError("Failed to fetch"));
    const { states } = await link(server, 3);
    expect(states.map((s) => s.kind)).toEqual(["starting", "waiting"]);
    expect(server.keys().filter((k) => k.startsWith("GET"))).toHaveLength(3);
  });

  it("fails with the wait a refused code asks for", async () => {
    const server = new FakeServer().on(
      "POST /device-links",
      failure(429, "rate_limited", "Too many links.", { "Retry-After": "120" }),
    );
    expect((await link(server)).states).toEqual([
      { kind: "starting" },
      { kind: "failed", message: "Too many attempts. Try again in 2 minutes." },
    ]);
  });

  it("fails saying the server needs an update when an older one answers what can't be used", async () => {
    const server = new FakeServer()
      .on("POST /device-links", json({ id: LINK, code: "ABCD-EFGH" }, 201))
      .on("GET /health", { ...health, version: "0.59.1" });
    expect((await link(server)).states).toEqual([
      { kind: "starting" },
      {
        kind: "failed",
        message:
          "This server needs an update. media.example.com runs Rabbit Ears 0.59.1. This app needs 0.60.0 or later.",
      },
    ]);
  });

  it("fails saying the app needs an update when the server refuses it as too old", async () => {
    const server = new FakeServer().on(
      "POST /device-links",
      failure(426, "client_too_old", "Update the app."),
    );
    expect((await link(server)).states.at(-1)).toEqual({
      kind: "failed",
      message:
        "This app needs an update. media.example.com no longer supports this version. Update Rabbit Ears to continue.",
    });
  });

  it("fails saying the app and server don't match when an approval can't be used", async () => {
    const server = new FakeServer()
      .on("POST /device-links", json(created, 201))
      .on(`GET /device-links/${LINK}`, poll("approved", { signIn: { me: signIn.me } }))
      .on("GET /health", { ...health, version: "0.99.0" });
    const { states } = await link(server);
    expect(states.at(-1)).toEqual({
      kind: "failed",
      message:
        "This app and the server don’t match. media.example.com runs Rabbit Ears 0.99.0; this app was built for 0.61.1. Update whichever is older.",
    });
  });

  it("keeps waiting through a status a newer server adds and a proxy's 401, asking no health", async () => {
    const proxy = new Response("<html>Proxy</html>", {
      status: 401,
      headers: { "Content-Type": "text/html" },
    });
    const server = new FakeServer()
      .on("POST /device-links", json({ ...created, extra: true }, 201))
      .on(
        `GET /device-links/${LINK}`,
        poll("scanned", { newer: 1 }),
        proxy,
        poll("approved", { signIn: { ...signIn, households: [] } }),
      );
    const { states } = await link(server);
    expect(states.map((s) => s.kind)).toEqual(["starting", "waiting", "approved"]);
    expect(server.keys()).not.toContain("GET /health");
  });

  it("tells nothing more once stopped", async () => {
    const server = new FakeServer()
      .on("POST /device-links", json(created, 201))
      .on(`GET /device-links/${LINK}`, poll("approved", { signIn }));
    const states: string[] = [];
    let wake = () => {};
    const stop = runLink({
      api: createApi({ baseUrl: BASE + API_BASE, fetch: server.fetch }),
      base: BASE,
      deviceName: "PlayStation",
      platform: "web",
      mismatch: async () => undefined,
      sleep: () => new Promise((r) => (wake = r)),
      onState: (s) => states.push(s.kind),
    });
    await expect.poll(() => states).toEqual(["starting", "waiting"]);
    stop();
    wake();
    await new Promise((r) => setTimeout(r, 10));
    expect(states).toEqual(["starting", "waiting"]);
    expect(server.keys()).toEqual(["POST /device-links"]);
  });

  it("still tells an approval a poll in flight brings after the stop, as it comes only once", async () => {
    for (const [answer, told] of [
      [poll("approved", { signIn }), ["starting", "waiting", "approved"]],
      [poll("denied"), ["starting", "waiting"]],
    ] as const) {
      let respond = (_: Response) => {};
      const server = new FakeServer()
        .on("POST /device-links", json(created, 201))
        .on(`GET /device-links/${LINK}`, () => new Promise<Response>((r) => (respond = r)));
      const states: LinkState[] = [];
      const stop = runLink({
        api: createApi({ baseUrl: BASE + API_BASE, fetch: server.fetch }),
        base: BASE,
        deviceName: "PlayStation",
        platform: "web",
        mismatch: async () => undefined,
        sleep: async () => {},
        onState: (s) => states.push(s),
      });
      await expect.poll(() => server.keys()).toContain(`GET /device-links/${LINK}`);
      stop();
      respond(json(answer));
      await new Promise((r) => setTimeout(r, 10));
      expect(states.map((s) => s.kind)).toEqual(told);
      expect(server.keys()).toHaveLength(2);
    }
  });
});

describe("linked", () => {
  const other = { token: "password-token", me: me([account(ADULT, "Ana")]) };

  it("signs in with an approval while the device still waits on that server", async () => {
    const server = new FakeServer();
    const model = testModel(server);
    await linked(model, BASE, signIn);
    expect(model.getState()).toMatchObject({ token: "device-token", me: signIn.me });
    expect(server.sent).toEqual([]);
  });

  it("signs out the device an approval made once this one moved on", async () => {
    const server = new FakeServer().on("POST /auth/sign-out", none());
    const elsewhere = testModel(server);
    elsewhere.disconnect();
    await linked(elsewhere, BASE, signIn);
    expect(elsewhere.getState().token).toBeUndefined();
    const signedIn = testModel(server);
    signedIn.signedIn(other);
    await linked(signedIn, BASE, signIn);
    expect(signedIn.getState().token).toBe("password-token");
    expect(server.sent.map((s) => [s.url, s.auth])).toEqual(
      Array(2).fill([`${BASE}/api/v2/auth/sign-out`, "Bearer device-token"]),
    );
  });
});

describe("linkAddress", () => {
  it("is the public address when the server names one, else the one connected to", () => {
    expect(linkAddress("http://10.0.0.7:8477")).toBe("10.0.0.7:8477/link");
    expect(linkAddress("http://10.0.0.7:8477", "https://media.example.com/")).toBe(
      "media.example.com/link",
    );
    expect(linkAddress("https://media.example.com:443")).toBe("media.example.com/link");
  });
});

describe("linkStatus", () => {
  it("counts the code down, and says how each end came", () => {
    const waiting: LinkState = { kind: "waiting", link: created };
    expect(linkStatus(waiting, 125)).toBe("Waiting for approval. This code expires in 2:05.");
    expect(linkStatus(waiting, 0)).toBe("This code expired.");
    expect(linkStatus({ kind: "starting" })).toBe("Getting a code.");
    expect(linkStatus({ kind: "expired" })).toBe("This code expired.");
    expect(linkStatus({ kind: "denied" })).toBe("This code was turned down.");
    expect(linkStatus({ kind: "failed", message: "No route." })).toBe("No route.");
  });
});

describe("signInProblem", () => {
  it("says how long to wait after too many tries, rounded up to minutes", () => {
    expect(signInProblem(new ApiError("Too many.", 429, [], "rate_limited", 61))).toBe(
      "Too many attempts. Try again in 2 minutes.",
    );
    expect(signInProblem(new ApiError("Too many.", 429))).toBe(
      "Too many attempts. Try again in 1 minute.",
    );
  });

  it("says the server's own message otherwise", () => {
    expect(signInProblem(new ApiError("Wrong email or password.", 401))).toBe(
      "Wrong email or password.",
    );
    expect(signInProblem(new TypeError("Failed to fetch"))).toBe("Failed to fetch");
  });
});
