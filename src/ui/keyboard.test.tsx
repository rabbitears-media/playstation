import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Keyboard } from "./keyboard";
import { Shown } from "./nav";

function Typed({ shown }: { shown: boolean }) {
  const [text, setText] = useState("");
  return (
    <Shown value={shown}>
      <output>{text}</output>
      <Keyboard value={text} onChange={setText} label="Search" />
    </Shown>
  );
}

afterEach(cleanup);

describe("Keyboard", () => {
  it("types printable keys and Backspace while shown", () => {
    render(<Typed shown />);
    fireEvent.keyDown(window, { key: "a" });
    fireEvent.keyDown(window, { key: "b" });
    fireEvent.keyDown(window, { key: "Backspace" });
    expect(screen.getByRole("status").textContent).toBe("a");
  });

  it("ignores keys while covered, and types again once shown", () => {
    const { rerender } = render(<Typed shown />);
    fireEvent.keyDown(window, { key: "a" });
    rerender(<Typed shown={false} />);
    fireEvent.keyDown(window, { key: "b" });
    expect(screen.getByRole("status").textContent).toBe("a");
    fireEvent.keyDown(window, { key: "Backspace" });
    expect(screen.getByRole("status").textContent).toBe("a");
    rerender(<Typed shown />);
    fireEvent.keyDown(window, { key: "c" });
    expect(screen.getByRole("status").textContent).toBe("ac");
  });
});
