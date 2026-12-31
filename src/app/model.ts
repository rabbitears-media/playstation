// The app's session: which server, the device's token, who this device is
// signed in as, and the profile browsing. Kept in the platform's storage so a
// launch picks up where the last one left off.
import { API_BASE, createApi, type Api, type Schemas } from "@rabbit-ears/core";
import type { ViewerCtx } from "@rabbit-ears/core/data";
import { Reporter } from "@rabbit-ears/core/report";
import type { Platform } from "../platform/platform";
import { serverMismatch, type Mismatch } from "./mismatch";
import { API_VERSION, APP_VERSION, CLIENT_NAME } from "./version";

export interface Server {
  /** The server's origin, as `https://media.example.com`. */
  base: string;
  health: Schemas["Health"];
}

export interface State {
  server?: Server;
  token?: string;
  me?: Schemas["Me"];
  /** The profile browsing; unset at Who's watching. */
  profileId?: string;
}

const SERVER = "server";
const TOKEN = "token";

export class Model {
  private state: State;
  private listeners = new Set<() => void>();
  /** What failed to read, sent to the server with the next signed-in request that succeeds. */
  readonly reporter = new Reporter(Date.now, () => globalThis.navigator?.userAgent ?? "unknown");

  constructor(readonly platform: Platform) {
    this.reporter.version = APP_VERSION;
    let server: Server | undefined;
    try {
      server = JSON.parse(platform.storage.get(SERVER) ?? "null") ?? undefined;
    } catch {
      server = undefined;
    }
    this.state = { server, token: server ? platform.storage.get(TOKEN) : undefined };
  }

  getState = (): State => this.state;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };

  protected set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  /** The platform's fetch, every request naming this client and the server release it is built for. */
  fetch = (req: Request): Promise<Response> => {
    req.headers.set("X-Client-Name", CLIENT_NAME);
    req.headers.set("X-Client-Api-Version", API_VERSION);
    return (this.platform.fetch ?? globalThis.fetch)(req);
  };

  /**
   * An API client for the server at base, as the device's token when it has one; signal aborts
   * every request it makes.
   */
  apiFor(base: string, signal?: AbortSignal): Api {
    const fetch = signal ? (req: Request) => this.fetch(new Request(req, { signal })) : this.fetch;
    return createApi({
      baseUrl: base + API_BASE,
      tokens: { get: () => this.state.token },
      fetch: this.reporter.wrap(fetch),
      identity: () => ({ clientVersion: APP_VERSION, deviceModel: this.platform.deviceModel }),
    });
  }

  /**
   * The mismatch the server at base names now, by refusal when it refused this build as too old,
   * else by its Health; none when Health gives no answer.
   */
  mismatch(base: string, refusal?: unknown): Promise<Mismatch | undefined> {
    return serverMismatch(base, this.fetch, refusal);
  }

  /** The API of the server connected to; throws before one is. */
  get api(): Api {
    if (!this.state.server) throw new Error("no server");
    return this.apiFor(this.state.server.base);
  }

  /** What reads as the browsing profile need; throws before a profile is chosen. */
  get viewer(): ViewerCtx {
    return this.viewerFor();
  }

  /** The viewer, every request aborted by signal, as a query's when it is cancelled. */
  viewerFor(signal?: AbortSignal): ViewerCtx {
    if (!this.state.profileId) throw new Error("no profile");
    if (!this.state.server) throw new Error("no server");
    return {
      api: this.apiFor(this.state.server.base, signal),
      profile: { id: this.state.profileId },
      health: this.state.server.health,
    };
  }

  /** Uses server from now on, signed out of any other. */
  connect(server: Server) {
    this.platform.storage.set(SERVER, JSON.stringify(server));
    this.platform.storage.set(TOKEN);
    this.set({ server, token: undefined, me: undefined, profileId: undefined });
  }

  /** Forgets the server, for connecting to another. */
  disconnect() {
    this.platform.storage.set(SERVER);
    this.platform.storage.set(TOKEN);
    this.set({ server: undefined, token: undefined, me: undefined, profileId: undefined });
  }

  /** Keeps the token a sign-in gave; Who's watching comes next. */
  signedIn(result: Schemas["SignInResult"]) {
    this.platform.storage.set(TOKEN, result.token);
    this.set({ token: result.token, me: result.me, profileId: undefined });
  }

  /** Forgets the token, as when the server no longer takes it. */
  signedOut() {
    this.platform.storage.set(TOKEN);
    this.set({ token: undefined, me: undefined, profileId: undefined });
  }

  setMe(me: Schemas["Me"]) {
    this.set({ me });
  }

  /** Browses as profileId. */
  chooseProfile(profileId: string) {
    this.set({ profileId });
  }

  /** Back to Who's watching. */
  switchProfile() {
    this.set({ profileId: undefined });
  }
}
