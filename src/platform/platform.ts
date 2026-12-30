// The seam between the app and the device it runs on. browser.ts runs the app
// in a desktop browser and in the tests; a console SDK's adapter takes its
// place without the app changing.
import type { Schemas } from "@rabbit-ears/core";

/** What a controller or remote asks for, whatever button sent it. */
export type Action = "up" | "down" | "left" | "right" | "select" | "back" | "playPause";

export interface Input {
  /** Calls fn for every action until the returned function is called. */
  listen(fn: (a: Action) => void): () => void;
}

export interface KeyValueStore {
  get(key: string): string | undefined;
  /** Stores value, or forgets the key when value is undefined. */
  set(key: string, value?: string): void;
}

/** Plays the streams the server hands out. */
export interface Playback {
  /**
   * What the device decodes, displays and routes, for the server's playback decision; base, the
   * server's origin, decides whether the network path counts as local.
   */
  snapshot(base: string): Promise<Schemas["CapabilitySnapshot"]>;
  /**
   * Plays stream on video from url, its streamUrl joined to the server, starting at its
   * positionMs; failed hears a failure the player cannot recover from. The returned function
   * releases what loading took. Called only once a snapshot has resolved, so an adapter may load
   * its player there.
   */
  load(
    video: HTMLVideoElement,
    url: string,
    stream: Schemas["PlaybackStream"],
    failed: (reason: string) => void,
  ): () => void;
}

export interface Lifecycle {
  /** Leaves the app. */
  exit(): void;
  /** Calls fn when the app goes to the background; returns the unsubscribe. */
  onHide(fn: () => void): () => void;
  /** Calls fn when the app is closing, as a page does at pagehide; returns the unsubscribe. */
  onClose(fn: () => void): () => void;
}

export interface Platform {
  /** The device's name on the server's device list, as "PlayStation 5". */
  deviceName: string;
  /** Sent as X-Device-Model. */
  deviceModel: string;
  /** The server's Platform enum has no console; the nearest value. */
  platform: Schemas["Platform"];
  input: Input;
  storage: KeyValueStore;
  playback: Playback;
  lifecycle: Lifecycle;
  fetch?: (req: Request) => Promise<Response>;
}
