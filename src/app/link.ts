// Signing this TV in: linking with a code an adult approves elsewhere, which
// the TV shows with its QR image and polls until decided, as every TV client
// signs in; or an email and password where no other device is at hand.
import { API_BASE, ApiError, ok, tooMany, type Api, type Schemas } from "@rabbit-ears/core";
import { clock } from "@rabbit-ears/core/format";

export type LinkState =
  | { kind: "starting" }
  | { kind: "waiting"; link: Schemas["DeviceLinkCreated"]; qr: string }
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
  sleep?: (ms: number) => Promise<void>;
}

/** The server asks for a poll every 5 seconds. */
const INTERVAL = 5000;

/** Runs one link until it ends or the function returned is called. */
export function runLink(o: LinkOptions): () => void {
  let stopped = false;
  const sleep = o.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const tell = (s: LinkState) => !stopped && o.onState(s);
  (async () => {
    tell({ kind: "starting" });
    let link: Schemas["DeviceLinkCreated"];
    try {
      link = await ok(
        o.api.POST("/device-links", { body: { deviceName: o.deviceName, platform: o.platform } }),
      );
    } catch (e) {
      return tell({ kind: "failed", message: signInProblem(e) });
    }
    const qr = `${o.base}${API_BASE}/device-links/${link.id}/qr?token=${encodeURIComponent(
      link.pollToken,
    )}`;
    tell({ kind: "waiting", link, qr });
    while (!stopped) {
      await sleep(INTERVAL);
      if (stopped) return;
      let poll: Schemas["DeviceLinkPoll"];
      try {
        poll = await ok(
          o.api.GET("/device-links/{linkId}", {
            params: { path: { linkId: link.id }, query: { token: link.pollToken } },
          }),
        );
      } catch (e) {
        // A link gone answers 404 for good, as after its one approved answer was lost.
        if (e instanceof ApiError && e.status === 404) return tell({ kind: "expired" });
        // An unreachable server or a server error keeps waiting; the code may still be approved.
        continue;
      }
      if (poll.status === "approved" && poll.signIn)
        return tell({ kind: "approved", signIn: poll.signIn });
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
