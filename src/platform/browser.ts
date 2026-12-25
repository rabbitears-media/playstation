// The Platform in a browser: the keyboard and the Gamepad API for input,
// localStorage, and hls.js over Media Source Extensions for playback.
import { browserPlayback } from "./browser-playback";
import { gamepadReader, keyAction } from "./keys";
import type { Action, KeyValueStore, Platform } from "./platform";

const PREFIX = "rabbit-ears.";

function storage(): KeyValueStore {
  return {
    get: (k) => localStorage.getItem(PREFIX + k) ?? undefined,
    set: (k, v) =>
      v === undefined ? localStorage.removeItem(PREFIX + k) : localStorage.setItem(PREFIX + k, v),
  };
}

function listen(fn: (a: Action) => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    const a = keyAction(e.key);
    if (!a) return;
    e.preventDefault();
    fn(a);
  };
  window.addEventListener("keydown", onKey);
  // Gamepads are sampled once a frame; one with the standard mapping counts.
  const read = gamepadReader();
  let frame = 0;
  const poll = () => {
    const pads = navigator.getGamepads?.() ?? [];
    const pad = pads.find((p) => p?.mapping === "standard");
    if (pad) read((i) => !!pad.buttons[i]?.pressed, performance.now()).forEach(fn);
    frame = requestAnimationFrame(poll);
  };
  frame = requestAnimationFrame(poll);
  return () => {
    window.removeEventListener("keydown", onKey);
    cancelAnimationFrame(frame);
  };
}

export function browserPlatform(): Platform {
  return {
    deviceName: "PlayStation",
    deviceModel: navigator.userAgent.includes("PlayStation") ? "PlayStation" : "Browser",
    platform: "web",
    input: { listen },
    storage: storage(),
    playback: browserPlayback(),
    lifecycle: {
      // A browser tab cannot close itself unless script opened it; the app says goodbye instead.
      exit: () => window.dispatchEvent(new Event("rabbit-ears:exit")),
      onHide: (fn) => {
        const h = () => document.visibilityState === "hidden" && fn();
        document.addEventListener("visibilitychange", h);
        window.addEventListener("pagehide", fn);
        return () => {
          document.removeEventListener("visibilitychange", h);
          window.removeEventListener("pagehide", fn);
        };
      },
      onClose: (fn) => {
        window.addEventListener("pagehide", fn);
        return () => window.removeEventListener("pagehide", fn);
      },
    },
  };
}
