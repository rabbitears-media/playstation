// STUB: the player's agent replaces this file.
import type { Playback } from "./platform";

export function browserPlayback(): Playback {
  return {
    snapshot: () => Promise.reject(new Error("not built")),
    load: () => () => {},
  };
}
