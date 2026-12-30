import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import { ADULT, FakeServer, json, testModel } from "../app/test-server";
import { ModelContext } from "./model-context";
import { NavProvider, useNav } from "./nav";
import { revokeRemovedArt, Tile, usePlayer } from "./tiles";

const MOVIE = "00000000-0000-4000-8000-000000000001";
const VIDEO = "00000000-0000-4000-8000-000000000002";
const AT = "2026-12-24T00:00:00Z";

function Probe() {
  const player = usePlayer();
  const nav = useNav();
  return (
    <>
      <button onClick={() => player.tile({ play: { id: MOVIE, kind: "movie" } })}>tile</button>
      <button
        onClick={() => {
          player.now({ id: MOVIE, from: "start" });
          player.now({ id: MOVIE, from: "start" });
        }}
      >
        twice
      </button>
      <button onClick={() => nav.push("detail", { id: MOVIE })}>open</button>
      <Tile tile={{ id: VIDEO, title: "video", line: "", play: { id: VIDEO, kind: "video" } }} />
    </>
  );
}

/** Probe, as a tab another tab can replace, over the screens pushed and their params. */
function Screens() {
  const nav = useNav();
  const [tab, setTab] = useState(true);
  return (
    <>
      {tab ? <Probe /> : null}
      <button onClick={() => setTab(false)}>other tab</button>
      <output>{nav.stack.map((r) => `${r.name} ${JSON.stringify(r.params)}`).join(", ")}</output>
    </>
  );
}

/** Screens over a server whose watch state answers only once released. */
function setup() {
  let release = () => {};
  const server = new FakeServer().on(
    `GET /profiles/${ADULT}/watch-state/${MOVIE}`,
    () =>
      new Promise<Response>(
        (r) =>
          (release = () =>
            r(
              json({
                itemId: MOVIE,
                positionMs: 60_000,
                watched: false,
                playCount: 0,
                changedAt: AT,
              }),
            )),
      ),
  );
  const model = testModel(server, "token");
  model.chooseProfile(ADULT);
  render(
    <ModelContext.Provider value={model}>
      <QueryClientProvider client={new QueryClient()}>
        <NavProvider>
          <Screens />
        </NavProvider>
      </QueryClientProvider>
    </ModelContext.Provider>,
  );
  const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));
  const stack = () => screen.getByRole("status").textContent;
  return { server, release: () => release(), settle, stack };
}

afterEach(cleanup);

describe("usePlayer", () => {
  it("pushes one player for presses made while the first is pending", async () => {
    const { server, release, settle, stack } = setup();
    fireEvent.click(screen.getByText("tile"));
    fireEvent.click(screen.getByText("tile"));
    await settle();
    release();
    await settle();
    expect(stack()).toBe(`player {"id":"${MOVIE}","from":"resume","edition":"default"}`);
    expect(server.keys()).toEqual([`GET /profiles/${ADULT}/watch-state/${MOVIE}`]);
  });

  it("pushes nothing when the screens changed before the answer", async () => {
    const { release, settle, stack } = setup();
    fireEvent.click(screen.getByText("tile"));
    fireEvent.click(screen.getByText("open"));
    await settle();
    release();
    await settle();
    expect(stack()).toBe(`detail {"id":"${MOVIE}"}`);
  });

  it("pushes nothing when the tab changed before the answer", async () => {
    const { release, settle, stack } = setup();
    fireEvent.click(screen.getByText("tile"));
    fireEvent.click(screen.getByText("other tab"));
    await settle();
    release();
    await settle();
    expect(stack()).toBe("");
  });

  it("pushes once for two pushes before the screen draws again", () => {
    const { stack } = setup();
    fireEvent.click(screen.getByText("twice"));
    expect(stack()).toBe(`player {"id":"${MOVIE}","from":"start"}`);
  });
});

describe("Tile", () => {
  it("plays on OK what has no page, as a video", async () => {
    const { server, settle, stack } = setup();
    fireEvent.click(screen.getByRole("button", { name: "video" }));
    await settle();
    expect(stack()).toBe(`player {"id":"${VIDEO}","from":"start"}`);
    expect(server.keys()).toContain(`GET /profiles/${ADULT}/watch-state/${VIDEO}`);
  });
});

describe("revokeRemovedArt", () => {
  it("revokes an artwork object URL once its query is removed, and no other", () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const queries = new QueryClient();
    revokeRemovedArt(queries);
    queries.setQueryData(["art", "a"], "blob:a");
    queries.setQueryData(["home", "a"], "blob:home");
    queries.removeQueries({ queryKey: ["art", "a"] });
    queries.removeQueries({ queryKey: ["home", "a"] });
    expect(revoke.mock.calls).toEqual([["blob:a"]]);
    revoke.mockRestore();
  });
});
