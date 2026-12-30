// Signing this TV in: linking with a code an adult approves elsewhere, which
// the TV shows with its QR image and polls until decided, as every TV client
// signs in; or an email and password where no other device is at hand.
import {
  API_BASE,
  ApiError,
  ok,
  serverUrl,
  tooMany,
  type Api,
  type Schemas,
  type ServerUrl,
} from "@rabbit-ears/core";
import { clock } from "@rabbit-ears/core/format";
import { checked, MismatchError, usableLink, usablePoll, type Mismatch } from "./mismatch";
import type { Model } from "./model";

export type LinkState =
  | { kind: "starting" }
  | { kind: "waiting"; link: Schemas["DeviceLinkCreated"]; qr?: ServerUrl }
  | { kind: "expired" }
  | { kind: "denied" }
  | { kind: "failed"; message: string }
  | { kind: "approved"; signIn: Schemas["SignInResult"] };

export interface LinkOptions {
  /** An anonymous client of the server. */
  api: Api;
  /** The server's origin. */
  base: string;
  deviceName: string;
  platform: Schemas["Platform"];
  onState(state: LinkState): void;
  /** The mismatch the server names now, asked of an answer this build can't use or a refusal of it. */
  mismatch(refusal?: unknown): Promise<Mismatch | undefined>;
  sleep?: (ms: number) => Promise<void>;
}

/** The server asks for a poll every 5 seconds. */
const INTERVAL = 5000;

/**
 * Runs one link until it ends or the function returned is called. An approval a poll in flight
 * brings is told even after the stop: the server hands its token over once, and that poll took it.
 */
export function runLink(o: LinkOptions): () => void {
  let stopped = false;
  const sleep = o.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const tell = (s: LinkState) => !stopped && o.onState(s);
  (async () => {
    tell({ kind: "starting" });
    let link: Schemas["DeviceLinkCreated"];
    try {
      link = await checked(
        () =>
          ok(
            o.api.POST("/device-links", {
              body: { deviceName: o.deviceName, platform: o.platform },
            }),
          ),
        usableLink,
        o.mismatch,
      );
    } catch (e) {
      return tell({ kind: "failed", message: signInProblem(e) });
    }
    const qr = serverUrl(
      o.base,
      `${API_BASE}/device-links/${encodeURIComponent(link.id)}/qr?token=${encodeURIComponent(link.pollToken)}`,
    );
    tell({ kind: "waiting", link, qr });
    while (!stopped) {
      await sleep(INTERVAL);
      if (stopped) return;
      let poll: Schemas["DeviceLinkPoll"];
      try {
        poll = await checked(
          () =>
            ok(
              o.api.GET("/device-links/{linkId}", {
                params: { path: { linkId: link.id }, query: { token: link.pollToken } },
              }),
            ),
          usablePoll,
          o.mismatch,
        );
      } catch (e) {
        // A link gone answers 404 for good, as after its one approved answer was lost.
        if (e instanceof ApiError && e.status === 404) return tell({ kind: "expired" });
        // A server that answered with what this build can't use ends it, saying what to update.
        if (e instanceof MismatchError) return tell({ kind: "failed", message: e.message });
        // An unreachable server or a server error keeps waiting, the code may still be approved,
        // until the code's time is up.
        if (Date.now() >= Date.parse(link.expiresAt)) return tell({ kind: "expired" });
        continue;
      }
      if (poll.status === "approved" && poll.signIn)
        return o.onState({ kind: "approved", signIn: poll.signIn });
      if (poll.status === "denied") return tell({ kind: "denied" });
      if (poll.status === "expired") return tell({ kind: "expired" });
    }
  })();
  return () => {
    stopped = true;
  };
}

/** `media.example.com:8477/link`: where to type the code when the QR cannot be scanned. */
export function linkAddress(base: string, publicUrl?: string): string {
  const url = publicUrl || base;
  return (
    url
      .replace(/^https?:\/\//, "")
      .replace(/\/+$/, "")
      .replace(/:443$|:80$/, "") + "/link"
  );
}

/** What the link screen says of the code; `remaining` seconds are left while it waits. */
export function linkStatus(state: LinkState, remaining?: number): string {
  switch (state.kind) {
    case "starting":
      return "Getting a code.";
    case "waiting":
      return remaining === undefined || remaining <= 0
        ? "This code expired."
        : `Waiting for approval. This code expires in ${clock(remaining)}.`;
    case "expired":
      return "This code expired.";
    case "denied":
      return "This code was turned down.";
    case "failed":
      return state.message;
    case "approved":
      return "Signing in.";
  }
}

/** What a refused sign-in or link request says: the server's own message, or how long to wait. */
export function signInProblem(e: unknown): string {
  if (e instanceof ApiError && e.status === 429) return tooMany(e);
  return e instanceof Error ? e.message : String(e);
}

/**
 * Signs in with a link's approval while this device still waits to sign in to base. One that
 * comes after it moved on, to another server or signed in another way, made a device the person
 * no longer wants: its token signs that device out.
 */
export async function linked(model: Model, base: string, signIn: Schemas["SignInResult"]) {
  const { server, token } = model.getState();
  if (server?.base === base && !token) return model.signedIn(signIn);
  await ok(
    model
      .apiFor(base)
      .POST("/auth/sign-out", { headers: { Authorization: `Bearer ${signIn.token}` } }),
  ).catch(() => {});
}
