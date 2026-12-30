// A server that answered, but with what this build can't use, named by the
// version its Health gives. It is told apart from no answer at all: a
// mismatch keeps the sign-in and says which side to update. What each
// usable check requires is what the app reads of that answer without a
// check of its own; every other field defaults when absent, and fields and
// values a newer server adds are passed by.
import { API_BASE, ApiError, createApi, ok, type Schemas } from "@rabbit-ears/core";
import { API_VERSION, precedes, SERVER_FLOOR } from "./version";

type Fetch = (req: Request) => Promise<Response>;

export type Mismatch =
  /** The server is older than SERVER_FLOOR. */
  | { kind: "server-behind"; host: string; server: string }
  /** The server is not too old, yet its answers don't read; no server is a Health that did not read either. */
  | { kind: "differs"; host: string; server?: string }
  /** The server refused this build as older than it supports. */
  | { kind: "client-behind"; host: string };

export function mismatchTitle(m: Mismatch): string {
  if (m.kind === "client-behind") return "This app needs an update";
  return m.kind === "server-behind"
    ? "This server needs an update"
    : "This app and the server don’t match";
}

export function mismatchDetail(m: Mismatch): string {
  if (m.kind === "client-behind")
    return `${m.host} no longer supports this version. Update Rabbit Ears to continue.`;
  if (m.kind === "server-behind")
    return `${m.host} runs Rabbit Ears ${m.server}. This app needs ${SERVER_FLOOR} or later.`;
  const runs = m.server ? `runs Rabbit Ears ${m.server}` : "runs a Rabbit Ears this app can’t read";
  return `${m.host} ${runs}; this app was built for ${API_VERSION}. Update whichever is older.`;
}

export class MismatchError extends Error {
  constructor(readonly mismatch: Mismatch) {
    super(`${mismatchTitle(mismatch)}. ${mismatchDetail(mismatch)}`);
  }
}

/** An answer that can't be used, from a server whose Health then gave no answer. */
export class Unreadable extends Error {
  constructor() {
    super("The server’s answer couldn’t be read.");
  }
}

/** The server at base as a person reads it: without its scheme. */
export const host = (base: string) => base.replace(/^https?:\/\//, "");

/** How long Health has to answer before it counts as no answer, here and in finding a server. */
export const PATIENCE = 5_000;

/** The server's refusal of this build as older than it supports. */
export const clientTooOld = (e: unknown) =>
  e instanceof ApiError && e.status === 426 && e.code === "client_too_old";

/**
 * The mismatch the server at base names now: client-behind for a refusal of this build as too
 * old, else by the version its Health gives; none when Health gets no answer within PATIENCE, or
 * answers an error status.
 */
export async function serverMismatch(
  base: string,
  fetch: Fetch = (r) => globalThis.fetch(r),
  refusal?: unknown,
): Promise<Mismatch | undefined> {
  if (clientTooOld(refusal)) return { kind: "client-behind", host: host(base) };
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let version: unknown;
  try {
    const health = await Promise.race([
      ok(createApi({ baseUrl: base + API_BASE, fetch }).GET("/health", { signal: abort.signal })),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          abort.abort();
          reject(new Error("no answer"));
        }, PATIENCE);
      }),
    ]);
    version = (health as { version?: unknown } | undefined)?.version;
  } catch (e) {
    return e instanceof SyntaxError ? { kind: "differs", host: host(base) } : undefined;
  } finally {
    clearTimeout(timer);
  }
  if (typeof version !== "string") return { kind: "differs", host: host(base) };
  return precedes(version, SERVER_FLOOR)
    ? { kind: "server-behind", host: host(base), server: version }
    : { kind: "differs", host: host(base), server: version };
}

/** The server's own unauthorized, in its error format: the device's token is no longer taken. */
export const unauthorized = (e: unknown) => e instanceof ApiError && e.code === "unauthorized";

/**
 * The server's own refusal, in its error format, that a launch's read takes as a mismatch: below
 * 500, and neither unauthorized nor internal. A proxy's error page has no code.
 */
export function refusedOwn(e: unknown): boolean {
  return (
    e instanceof ApiError &&
    !!e.code &&
    e.status < 500 &&
    e.code !== "unauthorized" &&
    e.code !== "internal"
  );
}

/**
 * call's answer when usable; else the mismatch the server names, else Unreadable. A refusal of
 * this build as too old throws its mismatch; any other refusal, which says why in its own words,
 * and no answer throw as they came.
 */
export async function checked<T>(
  call: () => Promise<unknown>,
  usable: (answer: unknown) => answer is T,
  mismatch: (refusal?: unknown) => Promise<Mismatch | undefined>,
): Promise<T> {
  let answer: unknown;
  try {
    answer = await call();
  } catch (e) {
    if (clientTooOld(e)) {
      const m = await mismatch(e);
      throw m ? new MismatchError(m) : e;
    }
    // A success whose body is not JSON.
    if (!(e instanceof SyntaxError)) throw e;
  }
  if (usable(answer)) return answer;
  const m = await mismatch();
  throw m ? new MismatchError(m) : new Unreadable();
}

const text = (v: unknown): v is string => typeof v === "string";
const object = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

function usableProfile(p: unknown): boolean {
  return (
    object(p) &&
    text(p.id) &&
    text(p.name) &&
    typeof p.hasPin === "boolean" &&
    typeof p.pending === "boolean"
  );
}

/**
 * me as far as launch needs it: its profiles that can be used, each other one left out; none when
 * none can.
 */
export function leastMe(me: unknown): Schemas["Me"] | undefined {
  if (!object(me) || !Array.isArray(me.profiles)) return undefined;
  const profiles = me.profiles.filter(usableProfile);
  return profiles.length ? ({ ...me, profiles } as Schemas["Me"]) : undefined;
}

export function usableSignIn(result: unknown): result is Schemas["SignInResult"] {
  return object(result) && text(result.token) && leastMe(result.me) !== undefined;
}

export function usableLink(link: unknown): link is Schemas["DeviceLinkCreated"] {
  return (
    object(link) && text(link.id) && text(link.code) && text(link.pollToken) && text(link.expiresAt)
  );
}

/** A poll whose status is any text: one a newer server adds keeps the link waiting. */
export function usablePoll(poll: unknown): poll is Schemas["DeviceLinkPoll"] {
  return (
    object(poll) && text(poll.status) && (poll.signIn === undefined || usableSignIn(poll.signIn))
  );
}
