import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup } from "@testing-library/react";
import { ADULT, FakeServer, json, testModel } from "../app/test-server";
import { ModelContext } from "./model-context";
import { NavProvider, useNav } from "./nav";
import { usePlayer } from "./tiles";

const MOVIE = "00000000-0000-4000-8000-000000000001";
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
      <output>{nav.stack.map((r) => r.name).join(" ")}</output>
    </>
  );
}

/** Probe over a server whose watch state answers only once released. */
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
          <Probe />
        </NavProvider>
      </QueryClientProvider>
    </ModelContext.Provider>,
  );
  const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));
  return { server, release: () => release(), settle, stack: () => screen.getByRole("status") };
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
    expect(stack().textContent).toBe("player");
    expect(server.keys()).toEqual([`GET /profiles/${ADULT}/watch-state/${MOVIE}`]);
  });

  it("pushes nothing when the screens changed before the answer", async () => {
    const { release, settle, stack } = setup();
    fireEvent.click(screen.getByText("tile"));
    fireEvent.click(screen.getByText("open"));
    await settle();
    release();
    await settle();
    expect(stack().textContent).toBe("detail");
  });

  it("pushes once for two pushes before the screen draws again", () => {
    const { stack } = setup();
    fireEvent.click(screen.getByText("twice"));
    expect(stack().textContent).toBe("player");
  });
});
