// For tests: a fake Rabbit Ears server at the fetch seam, answering each
// "METHOD /path" from its routes and recording every request, and a Model on
// a fake platform that talks to it. JSON follows openapi.yaml.
import { API_BASE, type Schemas } from "@rabbit-ears/core";
import type { Platform } from "../platform/platform";
import { Model } from "./model";

export const BASE = "https://media.example.com";
const T = "2026-12-01T00:00:00Z";

/**
 * A JSON body answered 200, a Response as is, an Error thrown as the network failing, or a
 * function whose Response answers when it resolves, for a request held in flight.
 */
export type Answer = unknown;

export interface Sent {
  key: string;
  url: string;
  query: URLSearchParams;
  body: unknown;
  auth: string | null;
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });

export const failure = (status: number, code: string, message: string, headers = {}) =>
  json({ code, message }, status, headers);

export const none = () => new Response(null, { status: 204 });

export class FakeServer {
  sent: Sent[] = [];
  private routes = new Map<string, Answer[]>();

  /** Answers key ("GET /me") with each answer in turn, the last from then on. */
  on(key: string, ...answers: Answer[]): this {
    this.routes.set(key, answers);
    return this;
  }

  fetch = async (req: Request): Promise<Response> => {
    const url = new URL(req.url);
    const key = `${req.method} ${url.pathname.replace(API_BASE, "")}`;
    const text = await req.text();
    this.sent.push({
      key,
      url: req.url,
      query: url.searchParams,
      body: text ? JSON.parse(text) : undefined,
      auth: req.headers.get("Authorization"),
    });
    const answers = this.routes.get(key);
    if (!answers) return failure(404, "not_found", `No route ${key}.`);
    const a = answers.length > 1 ? answers.shift() : answers[0];
    if (a instanceof Error) throw a;
    if (a instanceof Response) return a.clone();
    if (typeof a === "function") return a();
    return json(a);
  };

  keys = () => this.sent.map((s) => s.key);
}

export const health: Schemas["Health"] = {
  status: "ok",
  version: "0.63.0",
  setupRequired: false,
  passwordReset: false,
  serverName: "Home Media",
};

export function account(id: string, name: string, more: Partial<Schemas["Account"]> = {}) {
  return {
    id,
    kind: "adult",
    name,
    isAdmin: false,
    hasPin: false,
    pinLocked: false,
    pending: false,
    filterMode: "ratings",
    createdAt: T,
    modifiedAt: T,
    ...more,
  } satisfies Schemas["Account"];
}

export function me(profiles: Schemas["Account"][]): Schemas["Me"] {
  return {
    device: {
      id: "d0000000-0000-4000-8000-000000000001",
      name: "PlayStation",
      platform: "web",
      accountId: profiles[0].id,
      householdId: "e0000000-0000-4000-8000-000000000001",
      createdAt: T,
      modifiedAt: T,
    },
    account: profiles[0],
    activeProfileId: profiles[0].id,
    household: {
      id: "e0000000-0000-4000-8000-000000000001",
      name: "Rivera",
      adultId: profiles[0].id,
      createdAt: T,
      modifiedAt: T,
    },
    profiles,
    requests: false,
    gravatar: false,
    skipSegments: false,
  };
}

export function testPlatform(fetch: Platform["fetch"]): Platform {
  const kept = new Map<string, string>();
  return {
    deviceName: "PlayStation",
    deviceModel: "Test",
    platform: "web",
    input: { listen: () => () => {} },
    storage: {
      get: (k) => kept.get(k),
      set: (k, v) => void (v === undefined ? kept.delete(k) : kept.set(k, v)),
    },
    playback: {
      snapshot: () => Promise.reject(new Error("no playback in tests")),
      load: () => () => {},
    },
    lifecycle: { exit: () => {}, onHide: () => () => {}, onClose: () => () => {} },
    fetch,
  };
}

/** A Model connected to server at BASE, signed in with token when one is given. */
export function testModel(
  server: FakeServer,
  token?: string,
  signedInAs?: Schemas["Me"],
  serverHealth = health,
): Model {
  const model = new Model(testPlatform(server.fetch));
  model.connect({ base: BASE, health: serverHealth });
  if (token) model.signedIn({ token, me: signedInAs ?? me([account(ADULT, "Ana")]) });
  return model;
}

export const ADULT = "a0000000-0000-4000-8000-000000000001";
export const KID = "a0000000-0000-4000-8000-000000000002";
export const OTHER = "a0000000-0000-4000-8000-000000000003";

/** o without key, as a server that never sent it answers. */
export const without = <T extends object>(o: T, key: keyof T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([k]) => k !== key)) as Partial<T>;
