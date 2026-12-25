import type { Schemas } from "@rabbit-ears/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADULT, FakeServer, json, none, testModel } from "../../app/test-server";
import type { Action, Input } from "../../platform/platform";
import { InputProvider } from "../input";
import { ModelContext } from "../model-context";
import { NavProvider, useNav, type Params } from "../nav";
import { Player } from "./player";

const ITEM = "c0000000-0000-4000-8000-000000000001";
const NEXT = "c0000000-0000-4000-8000-000000000002";
const PL = "90000000-0000-4000-8000-000000000001";
const S1 = "50000000-0000-4000-8000-000000000001";
const S2 = "50000000-0000-4000-8000-000000000002";

const stream = (sessionId: string) =>
  ({
    sessionId,
    mediaFileId: "f0000000-0000-4000-8000-000000000001",
    entry: {
      position: 0,
      verdict: "direct_play",
      videoAction: "copy",
      audioAction: "copy",
      subtitleAction: "none",
      bad: false,
    },
    streamUrl: `/api/v2/streams/${sessionId}/0/file`,
    streamKind: "file",
    positionMs: 0,
    negotiated: { verdict: "direct_play", width: 1920, height: 1080, bitrate: 8_000_000 },
    rungs: [],
    sidecars: [],
  }) satisfies Schemas["PlaybackStream"];

/** The player pushed over nothing, as a detail page or Search pushes it; "left" once it pops. */
function Pushed({ params }: { params: Params }) {
  const { stack, push } = useNav();
  useEffect(() => push("player", params), [push, params]);
  const top = stack[stack.length - 1];
  return top ? <Player params={top.params} /> : <div data-testid="left" />;
}

function show(server: FakeServer, params: Params) {
  const model = testModel(server, "token");
  model.chooseProfile(ADULT);
  model.platform.playback = { snapshot: async () => ({}) as never, load: () => () => {} };
  let listener: ((a: Action) => void) | undefined;
  const input: Input = { listen: (fn) => ((listener = fn), () => {}) };
  render(
    <ModelContext.Provider value={model}>
      <QueryClientProvider client={new QueryClient()}>
        <InputProvider input={input} back={() => {}}>
          <NavProvider>
            <Pushed params={params} />
          </NavProvider>
        </InputProvider>
      </QueryClientProvider>
    </ModelContext.Provider>,
  );
  return { send: (a: Action) => act(() => listener!(a)) };
}

/** Plays the element to its end, as a browser does. */
function end() {
  const v = screen.getByTestId("player").querySelector("video")!;
  Object.defineProperty(v, "duration", { value: 1500, configurable: true });
  act(() => void v.dispatchEvent(new Event("ended")));
}

const started = (server: FakeServer, n = 1) =>
  waitFor(() =>
    expect(server.keys().filter((k) => k === "POST /playback/sessions")).toHaveLength(n),
  );

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Player", () => {
  it("ends the session where it is on Back, and leaves", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(`DELETE /playback/sessions/${S1}`, none());
    const { send } = show(server, { id: ITEM, from: "resume" });
    await started(server);
    send("back");
    await waitFor(() => expect(server.keys()).toContain(`DELETE /playback/sessions/${S1}`));
    expect(screen.getByTestId("left")).toBeTruthy();
    const end = server.sent.find((s) => s.key === `DELETE /playback/sessions/${S1}`)!;
    expect(end.query.get("positionMs")).toBe("0");
  });

  it("resumes in the edition the resume position belongs to", async () => {
    const ED = "e1000000-0000-4000-8000-000000000002";
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(`GET /profiles/${ADULT}/watch-state/${ITEM}`, {
        itemId: ITEM,
        positionMs: 600_000,
        editionId: ED,
        watched: false,
        playCount: 0,
        changedAt: "2026-12-01T00:00:00Z",
      });
    show(server, { id: ITEM, from: "resume" });
    await started(server);
    const start = server.sent.find((s) => s.key === "POST /playback/sessions")!;
    expect(start.body).toMatchObject({ itemId: ITEM, editionId: ED });
    expect(start.body).not.toHaveProperty("positionMs");
  });

  it("asks for no Up next after a title played alone, and leaves at its end", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201))
      .on(`DELETE /playback/sessions/${S1}`, none())
      .on(`GET /profiles/${ADULT}/up-next/${ITEM}`, { itemId: NEXT, kind: "episode", title: "x" });
    show(server, { id: ITEM, from: "start", alone: "1" });
    await started(server);
    end();
    await waitFor(() => expect(screen.getByTestId("left")).toBeTruthy());
    expect(server.keys()).toContain(`DELETE /playback/sessions/${S1}`);
    expect(server.keys().some((k) => k.includes("/up-next/"))).toBe(false);
  });

  it("offers Up next in the playlist it plays in, and Play plays it there from the start", async () => {
    const server = new FakeServer()
      .on("POST /playback/sessions", json(stream(S1), 201), json(stream(S2), 201))
      .on(`DELETE /playback/sessions/${S1}`, none())
      .on(`GET /profiles/${ADULT}/up-next/${ITEM}`, {
        itemId: NEXT,
        kind: "episode",
        title: "Severance · S1 E2 · Half Loop",
        index: 4,
      });
    const { send } = show(server, { id: ITEM, from: "resume", playlist: PL, n: "3" });
    await started(server);
    end();
    await screen.findByText("Next up: Severance · S1 E2 · Half Loop");
    const ask = server.sent.find((s) => s.key.includes("/up-next/"))!;
    expect(Object.fromEntries(ask.query)).toEqual({ playlistId: PL, index: "3" });
    send("playPause");
    await started(server, 2);
    const starts = server.sent.filter((s) => s.key === "POST /playback/sessions");
    expect(starts.map((s) => s.body)).toEqual([
      expect.objectContaining({ itemId: ITEM, playlistId: PL, index: 3 }),
      expect.objectContaining({ itemId: NEXT, positionMs: 0, playlistId: PL, index: 4 }),
    ]);
    expect(starts[0].body).not.toHaveProperty("positionMs");
  });
});
