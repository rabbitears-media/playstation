import { ApiError } from "@rabbit-ears/core";
import { describe, expect, it } from "vitest";
import { choose, openWho, pinProblem, profilesOf, signOut } from "./profiles";
import {
  account,
  ADULT,
  failure,
  FakeServer,
  KID,
  me,
  none,
  OTHER,
  testModel,
} from "./test-server";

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

  it("signs out on 401", async () => {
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
