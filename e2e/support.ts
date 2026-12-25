// Drives the app as a controller does, by key presses only, and acts as the adult whose phone
// approves the TV's code, through the demo server's API from Node. A run leaves nothing behind:
// the `demo` fixture signs the TV's device out, deletes the links the test approved or denied
// and puts back the watch states the test kept, and the adult's own sign-in, one per worker, is
// signed out after the worker's last test.
import { test as base, expect, type Locator, type Page } from "@playwright/test";
// The package's index re-exports extensionless paths, which Node cannot load outside a bundler.
import { API_BASE, createApi, ok, type Api, type Schemas } from "@rabbit-ears/core/api";
import { resolve } from "node:path";

const ENV = ["SCREENSHOTS_SERVER", "SCREENSHOTS_EMAIL", "SCREENSHOTS_PASSWORD"] as const;
export const NO_DEMO = `${ENV.join(", ")} not set; copy .envrc.local.sample to .envrc.local`;

/** The demo server's origin and its adult, or undefined while any of them is unset. */
export function demoEnv() {
  const [server, email, password] = ENV.map((n) => process.env[n]);
  if (!server || !email || !password) return undefined;
  return { server: server.replace(/\/+$/, ""), email, password };
}

export type Key =
  "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Enter" | "Escape" | "MediaPlayPause";

/** Presses key, as a remote's button, times times. */
export async function press(page: Page, key: Key, times = 1) {
  for (let i = 0; i < times; i++) await page.keyboard.press(key);
}

/** Types text as a keyboard's characters, which the on-screen keyboard takes. */
export const typeText = (page: Page, text: string) => page.keyboard.type(text);

export const focused = (page: Page) => page.locator(":focus");

/**
 * Presses arrows from wherever focus is toward target until it has focus: down or up while it
 * lies wholly below or above the focused element, else right or left.
 */
export async function moveTo(target: Locator, max = 40) {
  for (let i = 0; i < max; i++) {
    const key = await target.evaluate((el): Key | undefined => {
      const at = document.activeElement;
      if (el === at) return undefined;
      if (!at || at === document.body) return "ArrowDown";
      const [f, t] = [at.getBoundingClientRect(), el.getBoundingClientRect()];
      if (t.top >= f.bottom) return "ArrowDown";
      if (t.bottom <= f.top) return "ArrowUp";
      return t.left + t.right > f.left + f.right ? "ArrowRight" : "ArrowLeft";
    });
    if (!key) return;
    await target.page().keyboard.press(key);
  }
  await expect(target, `focus reaches it within ${max} presses`).toBeFocused({ timeout: 1 });
}

/** From a fresh app: types server's address on Connect and connects, which leads to Sign in. */
export async function connect(page: Page, server: string) {
  await page.goto("/");
  await expect(page.getByTestId("connect")).toBeVisible();
  await typeText(page, server);
  await expect(page.getByTestId("entry")).toHaveText(server);
  await moveTo(page.getByTestId("connect-submit"));
  await press(page, "Enter");
  // A server that answers only plain http asks to be accepted first.
  const plain = page.getByTestId("accept-http");
  await expect(page.getByTestId("sign-in").or(plain)).toBeVisible({ timeout: 20_000 });
  if (await plain.isVisible()) {
    await moveTo(plain);
    await press(page, "Enter");
  }
}

/** The code Sign in shows, as the server gave it. */
export async function linkCode(page: Page) {
  const code = page.getByTestId("link-code");
  await expect(code).toHaveText(/^\s*[0-9A-Z]{4}-[0-9A-Z]{4}\s*$/);
  return (await code.textContent())!.trim();
}

/** A typed API client for server, as token when given. */
export const client = (server: string, token?: string): Api =>
  createApi({ baseUrl: server + API_BASE, tokens: { get: () => token } });

export interface Demo {
  /** The demo server's origin. */
  server: string;
  /** The adult's API, from the adult's own device. */
  adult: Api;
  /** The adult's profile, the one the TV browses as. */
  profileId: string;
  /** Approves code as the adult; the TV's next poll signs it in. */
  approve(code: string): Promise<void>;
  /** Refuses code, so its link stops counting toward the server's limit of pending links. */
  deny(code: string): Promise<void>;
  /** Notes the profile's watch state of itemId, put back once the TV is signed out. */
  keep(itemId: string): Promise<void>;
}

/** Runs every step whatever the others do, then throws what failed. */
async function each(steps: (() => Promise<unknown>)[]) {
  const errors: unknown[] = [];
  for (const step of steps) await step().catch((e: unknown) => errors.push(e));
  if (errors.length > 1) throw new AggregateError(errors, errors.map(String).join("\n"));
  if (errors.length) throw errors[0];
}

/** Playwright's test with `demo`, which skips the test while the demo is not configured. */
export const test = base.extend<{ demo: Demo }, { adult: Api | undefined }>({
  adult: [
    // eslint-disable-next-line no-empty-pattern -- Playwright reads the fixtures a fixture takes from its first parameter's pattern.
    async ({}, use) => {
      const env = demoEnv();
      if (!env) return use(undefined);
      const { token } = await ok(
        client(env.server).POST("/auth/sign-in", {
          body: {
            email: env.email,
            password: env.password,
            deviceName: "Smoke tests",
            platform: "web",
          },
        }),
      );
      const api = client(env.server, token);
      try {
        await use(api);
      } finally {
        await ok(api.POST("/auth/sign-out"));
      }
    },
    { scope: "worker" },
  ],
  demo: async ({ page, adult: api }, use, info) => {
    const env = demoEnv();
    info.skip(!env || !api, NO_DEMO);
    const adult = api!;
    const profileId = (await ok(adult.GET("/me"))).account.id;
    const links: string[] = [];
    // Each kept item's watch state before the test; undefined where it had none.
    const kept = new Map<string, Schemas["WatchState"] | undefined>();
    const statePath = (itemId: string) => ({ params: { path: { profileId, itemId } } });
    await use({
      server: env!.server,
      adult,
      profileId,
      approve: async (code) => {
        const link = await ok(adult.POST("/link/{code}/approve", { params: { path: { code } } }));
        links.push(link.id);
      },
      deny: async (code) => {
        await ok(adult.POST("/link/{code}/deny", { params: { path: { code } } }));
        const decided = await ok(adult.GET("/household/device-links", {}));
        links.push(...decided.items.filter((l) => l.code === code).map((l) => l.id));
      },
      keep: async (itemId) => {
        if (kept.has(itemId)) return;
        const read = adult.GET("/profiles/{profileId}/watch-state/{itemId}", statePath(itemId));
        kept.set(itemId, (await read).response.status === 404 ? undefined : await ok(read));
      },
    });
    const path = "/profiles/{profileId}/watch-state/{itemId}";
    // In this order: links first, so the TV cannot collect a token after its device is signed out;
    // watch states once the TV can report no more positions.
    await each([
      ...links.map(
        (linkId) => () =>
          ok(adult.DELETE("/household/device-links/{linkId}", { params: { path: { linkId } } })),
      ),
      async () => {
        const token = await page.evaluate(() => localStorage.getItem("rabbit-ears.token"));
        if (!token) return;
        const tv = client(env!.server, token);
        await ok(tv.POST("/auth/sign-out"));
        expect((await tv.GET("/me")).response.status, "the TV's device is signed out").toBe(401);
      },
      ...[...kept].map(([itemId, before]) => async () => {
        if (before) {
          const { watched, positionMs, editionId } = before;
          await ok(
            adult.PUT(path, { ...statePath(itemId), body: { watched, positionMs, editionId } }),
          );
        } else {
          const { response } = await adult.DELETE(path, statePath(itemId));
          expect([204, 404], `the watch state of ${itemId} is forgotten`).toContain(
            response.status,
          );
        }
      }),
    ]);
  },
});

/** From a fresh app: connects, then signs in with the code the adult approves, to Who's watching. */
export async function signIn(page: Page, demo: Demo) {
  await connect(page, demo.server);
  await demo.approve(await linkCode(page));
  // The TV polls its link every few seconds.
  await expect(page.getByTestId("who")).toBeVisible({ timeout: 20_000 });
}

/** Where the player's video is, in seconds. */
export const videoAt = (page: Page) =>
  page
    .getByTestId("player")
    .locator("video")
    .evaluate((v: HTMLVideoElement) => v.currentTime);

/** The TV's request that ends its playback session; once answered, no report moves the state. */
export const sessionEnd = (page: Page) =>
  page.waitForResponse(
    (r) => r.request().method() === "DELETE" && /\/playback\/sessions\/[^/?]+(\?|$)/.test(r.url()),
  );

const SHOTS = resolve(import.meta.dirname, "../screenshots/tv");

interface Fetches {
  fetching?: number;
  /** When the last fetch settled, in page milliseconds. */
  settled?: number;
}

/**
 * Counts the page's fetches in flight from its next navigation on, for shoot() to wait out: the
 * app draws artwork only once its fetch has answered, so an image not yet fetched is no image.
 */
export const trackFetches = (page: Page) =>
  page.addInitScript(() => {
    const w = window as Fetches;
    const real = window.fetch;
    w.fetching = 0;
    window.fetch = (...args) => {
      w.fetching!++;
      return real.apply(window, args).finally(() => {
        w.fetching!--;
        w.settled = performance.now();
      });
    };
  });

/** Writes screenshots/tv/<name>.png once the page's fetches have settled and its images loaded. */
export async function shoot(page: Page, name: string) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const w = window as Fetches;
          return !w.fetching && performance.now() - (w.settled ?? 0) > 500;
        }),
      { message: `${name}: fetches still in flight`, timeout: 20_000 },
    )
    .toBe(true);
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          [...document.images]
            .filter((i) => {
              const r = i.getBoundingClientRect();
              return i.checkVisibility() && r.bottom > 0 && r.top < innerHeight && r.width > 0;
            })
            .filter((i) => !i.complete || !i.naturalWidth)
            .map((i) => i.src),
        ),
      { message: `${name}: images still loading or broken`, timeout: 20_000 },
    )
    .toEqual([]);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: "disabled", caret: "hide" });
}
