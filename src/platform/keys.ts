// The browser adapter's input: keyboard keys and a standard-mapping gamepad,
// both as Actions. A held direction repeats, as a remote's does.
import type { Action } from "./platform";

const KEYS: Record<string, Action> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Enter: "select",
  Escape: "back",
  BrowserBack: "back",
  GoBack: "back",
  MediaPlayPause: "playPause",
  MediaPlay: "playPause",
  MediaPause: "playPause",
  ContextMenu: "menu",
};

/** The action a KeyboardEvent.key names, if any. */
export const keyAction = (key: string): Action | undefined => KEYS[key];

/**
 * The W3C standard gamepad mapping's buttons: 0 bottom face (Cross), 1 right face (Circle),
 * 9 the right center button (Options), 12 to 15 the D-pad.
 */
export const BUTTONS: [index: number, action: Action][] = [
  [12, "up"],
  [13, "down"],
  [14, "left"],
  [15, "right"],
  [0, "select"],
  [1, "back"],
  [9, "menu"],
];

const DIRECTIONS = new Set<Action>(["up", "down", "left", "right"]);
/** A held direction repeats after FIRST_REPEAT_MS, then every REPEAT_MS. */
export const FIRST_REPEAT_MS = 400;
export const REPEAT_MS = 120;

/**
 * Turns successive samples of which buttons are down into actions: a press as it goes down,
 * and a held direction's repeats. `now` is in milliseconds.
 */
export function gamepadReader() {
  const since = new Map<number, number>();
  const last = new Map<number, number>();
  return (pressed: (index: number) => boolean, now: number): Action[] => {
    const out: Action[] = [];
    for (const [i, a] of BUTTONS) {
      if (!pressed(i)) {
        since.delete(i);
        last.delete(i);
        continue;
      }
      const t0 = since.get(i);
      if (t0 === undefined) {
        since.set(i, now);
        last.set(i, now);
        out.push(a);
      } else if (DIRECTIONS.has(a)) {
        const gap = last.get(i) === t0 ? FIRST_REPEAT_MS : REPEAT_MS;
        if (now - last.get(i)! >= gap) {
          last.set(i, now);
          out.push(a);
        }
      }
    }
    return out;
  };
}
