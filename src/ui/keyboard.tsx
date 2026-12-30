// The on-screen keyboard every text entry uses, driven by the D-pad. A
// keyboard's printable keys and Backspace type into it too.
import { useEffect, useRef, useState } from "react";
import { useShown } from "./nav";

const ROWS = ["abcdefghij", "klmnopqrst", "uvwxyz.-_@", "1234567890", "!#$%&*?+:/"];

export function Keyboard({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  /** What the keyboard types, for assistive tech. */
  label: string;
}) {
  const [shift, setShift] = useState(false);
  const valueRef = useRef(value);
  const changeRef = useRef(onChange);
  useEffect(() => {
    valueRef.current = value;
    changeRef.current = onChange;
  });
  // A covered keyboard, as under a pushed screen, takes no keys.
  const shown = useShown();
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Backspace") changeRef.current(valueRef.current.slice(0, -1));
      else if (e.key.length === 1) changeRef.current(valueRef.current + e.key);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown]);
  const type = (c: string) => onChange(value + (shift ? c.toUpperCase() : c));
  return (
    <div className="keyboard" role="group" aria-label={label} data-section>
      {ROWS.map((row) => (
        <div className="keyboard-row" key={row}>
          {[...row].map((c) => (
            <button key={c} className="key" data-focusable data-key={c} onClick={() => type(c)}>
              {shift ? c.toUpperCase() : c}
            </button>
          ))}
        </div>
      ))}
      <div className="keyboard-row">
        <button
          className="key wide"
          data-focusable
          aria-pressed={shift}
          onClick={() => setShift((s) => !s)}
        >
          Shift
        </button>
        <button className="key wide" data-focusable onClick={() => onChange(value + " ")}>
          Space
        </button>
        <button className="key wide" data-focusable onClick={() => onChange(value.slice(0, -1))}>
          Delete
        </button>
        <button className="key wide" data-focusable onClick={() => onChange("")}>
          Clear
        </button>
      </div>
    </div>
  );
}
