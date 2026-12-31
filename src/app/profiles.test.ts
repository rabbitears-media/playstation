import { ApiError } from "@rabbit-ears/core";
import { describe, expect, it, vi } from "vitest";
import { MismatchError, Unreadable } from "./mismatch";
import { choose, openWho, pinProblem, profilesOf, signOut } from "./profiles";
import {
  account,
  ADULT,
  failure,
  FakeServer,
  health,
  KID,
  me,
  none,
  OTHER,
  testModel,
  without,
} from "./test-server";

/** An error page in a proxy's format, not the server's. */
const proxyPage = (status: number) =>
  new Response("<html>Sign in to the proxy</html>", {
    status,
    headers: { "Content-Type": "text/html" },
  });
const notJson = () =>
  new Response("<html>Hello</html>", {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
const healthAt = (version: string) => ({ ...health, version });

const ana = account(ADULT, "Ana");
const kid = account(KID, "Kit", { kind: "kid", hasPin: true });
const household = me([ana, kid]);

describe("profilesOf", () => {
  it("offers the household's profiles, not an invited adult yet to join or one revoked", () => {
    const pending = account(OTHER, "Pat", { pending: true });
    const revoked = account("a0000000-0000-4000-8000-000000000004", "Rev", {
      revokedAt: "2026-12-02T00:00:00Z",
    });
    expect(profilesOf(me([ana, pending, kid, revoked])).map((p) => p.name)).toEqual(["Ana", "Kit"]);
  });
});

describe("openWho", () => {
  it("locks the device before reading who it may switch to, and keeps that", async () => {
    const server = new FakeServer().on("POST /me/lock", none()).on("GET /me", household);
    const model = testModel(server, "tok");
    expect(await openWho(model)).toEqual(household);
    expect(server.keys()).toEqual(["POST /me/lock", "GET /me"]);
    expect(server.sent.every((s) => s.auth === "Bearer tok")).toBe(true);
    expect(model.getState().me).toEqual(household);
  });

  it("reads the profiles even when the lock fails otherwise than 401", async () => {
    const server = new FakeServer()
      .on("POST /me/lock", failure(500, "internal", "Oops."))
      .on("GET /me", household);
    const model = testModel(server, "tok");
    expect(await openWho(model)).toEqual(household);
    expect(model.getState().token).toBe("tok");
  });

  it("signs out when the server no longer takes the token", async () => {
    for (const [lock, read] of [
      [failure(401, "unauthorized", "Signed out."), household],
      [none(), failure(401, "unauthorized", "Signed out.")],
    ]) {
      const server = new FakeServer().on("POST /me/lock", lock).on("GET /me", read);
      const model = testModel(server, "tok");
      await expect(openWho(model)).rejects.toMatchObject({ status: 401 });
      expect(model.getState().token).toBeUndefined();
    }
  });
});

describe("openWho across versions", () => {
  const read = (answer: unknown, healthAnswer: unknown = healthAt("0.63.0")) => {
    const server = new FakeServer()
      .on("POST /me/lock", none())
      .on("GET /me", answer)
      .on("GET /health", healthAnswer);
    return { server, model: testModel(server, "tok") };
  };

  it("is out of reach, asking no health, for no answer, a 5xx and a proxy's error page", async () => {
    for (const answer of [
      new TypeError("Failed to fetch"),
      failure(503, "unavailable", "Starting up."),
      failure(500, "internal", "Oops."),
      proxyPage(401),
      proxyPage(403),
    ]) {
      const { server, model } = read(answer);
      const e = await openWho(model).catch((x: unknown) => x);
      expect(e).not.toBeInstanceOf(MismatchError);
      expect(model.getState().token).toBe("tok");
      expect(server.keys()).not.toContain("GET /health");
    }
  });

  it("keeps the sign-in when a proxy refuses the lock with 401", async () => {
    const server = new FakeServer()
      .on("POST /me/lock", proxyPage(401))
      .on("GET /me", me([account(ADULT, "Ana")]));
    const model = testModel(server, "tok");
    await openWho(model);
    expect(model.getState().token).toBe("tok");
  });

  it("says an older server needs an update when its Me can't be used", async () => {
    const older = without(me([account(ADULT, "Ana")]), "profiles");
    for (const answer of [older, notJson(), failure(400, "bad_request", "Unknown field.")]) {
      const { model } = read(answer, healthAt("0.59.1"));
      const e = await openWho(model).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(MismatchError);
      expect((e as MismatchError).mismatch).toEqual({
        kind: "server-behind",
        host: "media.example.com",
        server: "0.59.1",
      });
      expect((e as Error).message).toBe(
        "This server needs an update. media.example.com runs Rabbit Ears 0.59.1. This app needs 0.60.0 or later.",
      );
      expect(model.getState().token).toBe("tok");
    }
  });

  it("says the app and server don't match when a server not too old answers what can't be used", async () => {
    const noName = me([{ ...account(ADULT, "Ana"), name: undefined as unknown as string }]);
    for (const [answer, version] of [
      [noName, "0.63.0"],
      [failure(404, "not_found", "No such route."), "0.99.0"],
      [noName, "0.60.0"],
    ] as const) {
      const { model } = read(answer, healthAt(version));
      const e = await openWho(model).catch((x: unknown) => x);
      expect((e as Error).message).toBe(
        `This app and the server don’t match. media.example.com runs Rabbit Ears ${version}; this app was built for 0.63.0. Update whichever is older.`,
      );
    }
  });

  it("says the app can't read the server when Health can't be read either", async () => {
    for (const h of [notJson(), { status: "ok" }]) {
      const { model } = read(notJson(), h);
      const e = await openWho(model).catch((x: unknown) => x);
      expect((e as Error).message).toBe(
        "This app and the server don’t match. media.example.com runs a Rabbit Ears this app can’t read; this app was built for 0.63.0. Update whichever is older.",
      );
    }
  });

  it("is out of reach when Health gives no answer after an answer that can't be used", async () => {
    for (const h of [new TypeError("Failed to fetch"), failure(502, "bad_gateway", "Down.")]) {
      const { model } = read({}, h);
      await expect(openWho(model)).rejects.toBeInstanceOf(Unreadable);
      expect(model.getState().token).toBe("tok");
    }
    const { model } = read(failure(404, "not_found", "No such route."), new TypeError("x"));
    await expect(openWho(model)).rejects.toMatchObject({ status: 404 });
  });

  it("says the app needs an update when the server refuses it as too old, asking no health", async () => {
    const { server, model } = read(failure(426, "client_too_old", "Update the app."));
    const e = await openWho(model).catch((x: unknown) => x);
    expect((e as MismatchError).mismatch).toEqual({
      kind: "client-behind",
      host: "media.example.com",
    });
    expect((e as Error).message).toBe(
      "This app needs an update. media.example.com no longer supports this version. Update Rabbit Ears to continue.",
    );
    expect(model.getState().token).toBe("tok");
    expect(server.keys()).not.toContain("GET /health");
  });

  it("signs out on the server's own unauthorized, asking no health", async () => {
    const { server, model } = read(failure(401, "unauthorized", "Signed out."));
    await expect(openWho(model)).rejects.toMatchObject({ code: "unauthorized" });
    expect(model.getState().token).toBeUndefined();
    expect(server.keys()).not.toContain("GET /health");
  });

  it("uses an older server's Me without skipSegments, and a newer one's unknown fields and values", async () => {
    const older = without(me([account(ADULT, "Ana")]), "skipSegments");
    const newer = {
      ...me([account(ADULT, "Ana", { kind: "teen" as "adult", filterMode: "ages" as "ratings" })]),
      skipSegments: true,
      futureField: { nested: [1, 2] },
    };
    for (const answer of [older, newer]) {
      const { server, model } = read(answer);
      expect(await openWho(model)).toEqual(answer);
      expect(model.getState().me).toEqual(answer);
      expect(server.keys()).not.toContain("GET /health");
    }
  });

  it("launches with the profiles that read when one doesn't, reporting it once to the server", async () => {
    const broken = { ...kid, hasPin: "yes" as unknown as boolean };
    const { server, model } = read(me([ana, broken]));
    server.on(`POST /profiles/${ADULT}/unlock`, none()).on("POST /client-errors", none());
    expect((await openWho(model)).profiles).toEqual([ana]);
    await openWho(model);
    expect(model.getState().token).toBe("tok");
    expect(server.keys()).not.toContain("GET /health");
    await choose(model, ana);
    await vi.waitFor(() => expect(server.keys()).toContain("POST /client-errors"));
    const sent = server.sent.filter((s) => s.key === "POST /client-errors");
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatchObject({ entries: [{ context: "who.me" }] });
    expect(sent[0].auth).toBe("Bearer tok");
  });
});

describe("choose", () => {
  it("unlocks a profile without a PIN and browses as it", async () => {
    const server = new FakeServer().on(`POST /profiles/${ADULT}/unlock`, none());
    const model = testModel(server, "tok");
    await choose(model, ana);
    expect(server.sent).toMatchObject([{ key: `POST /profiles/${ADULT}/unlock`, body: {} }]);
    expect(model.getState().profileId).toBe(ADULT);
  });

  it("sends a profile's PIN", async () => {
    const server = new FakeServer().on(`POST /profiles/${KID}/unlock`, none());
    const model = testModel(server, "tok");
    await choose(model, kid, "0420");
    expect(server.sent[0].body).toEqual({ pin: "0420" });
    expect(model.getState().profileId).toBe(KID);
  });

  it("stays at Who's watching when the server refuses the PIN", async () => {
    const server = new FakeServer().on(
      `POST /profiles/${KID}/unlock`,
      failure(403, "forbidden", "Wrong PIN."),
    );
    const model = testModel(server, "tok");
    await expect(choose(model, kid, "1111")).rejects.toMatchObject({ status: 403 });
    expect(model.getState()).toMatchObject({ token: "tok", profileId: undefined });
  });

  it("keeps the sign-in when a proxy refuses with 401", async () => {
    const server = new FakeServer().on(`POST /profiles/${ADULT}/unlock`, proxyPage(401));
    const model = testModel(server, "tok");
    await expect(choose(model, ana)).rejects.toMatchObject({ status: 401 });
    expect(model.getState()).toMatchObject({ token: "tok", profileId: undefined });
  });

  it("signs out on the server's own unauthorized", async () => {
    const server = new FakeServer().on(
      `POST /profiles/${ADULT}/unlock`,
      failure(401, "unauthorized", "Signed out."),
    );
    const model = testModel(server, "tok");
    await expect(choose(model, ana)).rejects.toMatchObject({ status: 401 });
    expect(model.getState()).toMatchObject({ token: undefined, profileId: undefined });
  });
});

describe("signOut", () => {
  it("signs out on the server, and here even when the server does not answer", async () => {
    const server = new FakeServer().on("POST /auth/sign-out", none());
    const model = testModel(server, "tok");
    await signOut(model);
    expect(server.sent).toMatchObject([{ key: "POST /auth/sign-out", auth: "Bearer tok" }]);
    expect(model.getState().token).toBeUndefined();
    expect(model.getState().server).toBeDefined();
    const down = testModel(new FakeServer().on("POST /auth/sign-out", new TypeError("x")), "tok");
    await signOut(down);
    expect(down.getState().token).toBeUndefined();
  });
});

describe("pinProblem", () => {
  it("tells a wrong PIN from one locked after too many tries", () => {
    expect(pinProblem(new ApiError("Wrong PIN.", 403, [], "forbidden"))).toBe(
      "That PIN isn’t right.",
    );
    expect(pinProblem(new ApiError("Locked.", 403, [], "pin_locked"))).toBe(
      "Too many tries. Try again in 15 minutes.",
    );
    expect(pinProblem(new TypeError("Failed to fetch"))).toBe("Failed to fetch");
  });
});
