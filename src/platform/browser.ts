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
  // A gamepad with the standard mapping is sampled once a frame while one is connected; the
  // first frame without one stops the loop, and a connection starts it again.
  const read = gamepadReader();
  const standard = () => navigator.getGamepads?.().find((p) => p?.mapping === "standard");
  let frame = 0;
  const poll = () => {
    const pad = standard();
    frame = pad ? requestAnimationFrame(poll) : 0;
    if (pad) read((i) => !!pad.buttons[i]?.pressed, performance.now()).forEach(fn);
  };
  const start = () => {
    if (!frame && standard()) frame = requestAnimationFrame(poll);
  };
  start();
  window.addEventListener("gamepadconnected", start);
  return () => {
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("gamepadconnected", start);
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
