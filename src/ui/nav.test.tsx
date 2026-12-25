import { act, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { describe, expect, it } from "vitest";
import { NavProvider, useNav, type Nav } from "./nav";

const seen: (Element | null)[] = [];
const got: { nav?: Nav } = {};

// Stands in for the shell, whose effects after a pop focus the first tab when focus is on the
// body: the pushed screen's origin must have focus back by then.
function Screens() {
  const nav = useNav();
  const top = nav.stack[nav.stack.length - 1];
  useEffect(() => {
    got.nav = nav;
  });
  useEffect(() => {
    seen.push(document.activeElement);
  }, [nav.stack]);
  return (
    <>
      <div hidden={!!top}>
        <button data-testid="origin">Result</button>
      </div>
      {top && <button data-testid="pushed">Player</button>}
    </>
  );
}

describe("NavProvider", () => {
  it("puts focus back on the pushed screen's origin before the screen below runs its effects", () => {
    render(
      <NavProvider>
        <Screens />
      </NavProvider>,
    );
    const origin = screen.getByTestId("origin");
    origin.focus();
    act(() => got.nav!.push("player"));
    screen.getByTestId("pushed").focus();
    seen.length = 0;
    act(() => {
      got.nav!.pop();
    });
    expect(seen).toEqual([origin]);
    expect(document.activeElement).toBe(origin);
  });

  it("pops nothing when no screen is pushed", () => {
    render(
      <NavProvider>
        <Screens />
      </NavProvider>,
    );
    let popped = true;
    act(() => {
      popped = got.nav!.pop();
    });
    expect(popped).toBe(false);
  });
});
