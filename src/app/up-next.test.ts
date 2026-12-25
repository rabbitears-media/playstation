import { describe, expect, it } from "vitest";
import { ADULT, FakeServer, none, testModel } from "./test-server";
import { nextParams, nextUp } from "./up-next";

const EP1 = "c0000000-0000-4000-8000-000000000001";
const EP2 = "c0000000-0000-4000-8000-000000000002";
const UP = `GET /profiles/${ADULT}/up-next/${EP1}`;

const viewer = (server: FakeServer) => {
  const model = testModel(server, "token");
  model.chooseProfile(ADULT);
  return model.viewer;
};

describe("nextUp", () => {
  it("offers what the server plays next for the profile", async () => {
    const next = { itemId: EP2, kind: "episode", title: "Severance · S1 E2 · Half Loop" };
    const server = new FakeServer().on(UP, next);
    expect(await nextUp(viewer(server), EP1, false)).toEqual(next);
    expect(server.keys()).toEqual([UP]);
  });

  it("offers nothing when the server has nothing next or cannot say", async () => {
    expect(await nextUp(viewer(new FakeServer().on(UP, none())), EP1, false)).toBeUndefined();
    expect(await nextUp(viewer(new FakeServer()), EP1, false)).toBeUndefined();
  });

  it("offers nothing after a title played alone, without asking", async () => {
    const server = new FakeServer().on(UP, { itemId: EP2, kind: "episode", title: "Next" });
    expect(await nextUp(viewer(server), EP1, true)).toBeUndefined();
    expect(server.sent).toEqual([]);
  });
});

describe("nextParams", () => {
  const PL = "90000000-0000-4000-8000-000000000001";
  const next = { itemId: EP2, kind: "episode" as const, title: "Next" };

  it("plays next from the start, in the playlist row or collection the server names", () => {
    expect(nextParams({ ...next, index: 4 }, { playlistId: PL, index: 3 })).toEqual({
      id: EP2,
      from: "start",
      playlist: PL,
      n: "4",
    });
    expect(nextParams({ ...next, collectionId: PL }, { collectionId: PL })).toEqual({
      id: EP2,
      from: "start",
      collection: PL,
    });
    expect(nextParams(next, {})).toEqual({ id: EP2, from: "start" });
    expect(nextParams({ ...next, editionId: PL, index: 2 }, { playlistId: PL })).toEqual({
      id: EP2,
      from: "start",
      edition: PL,
      playlist: PL,
      n: "2",
    });
  });
});
