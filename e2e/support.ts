// Drives the app as a controller does, by key presses only, and acts as the adult whose phone
// approves the TV's code, through the demo server's API from Node. A test that signs the TV in
// leaves nothing behind: the `demo` fixture signs the TV's device out and deletes the links the
// test approved or denied.
import { test as base, expect, type Locator, type Page } from "@playwright/test";
// The package's index re-exports extensionless paths, which Node cannot load outside a bundler.
import { API_BASE, createApi, ok, type Api } from "@rabbit-ears/core/api";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const ENV = ["SCREENSHOTS_SERVER", "SCREENSHOTS_EMAIL", "SCREENSHOTS_PASSWORD"] as const;
export const NO_DEMO = `${ENV.join(", ")} not set; copy .envrc.local.sample to .envrc.local`;

/** The demo server's origin and its adult, or undefined while any of them is unset. */
export function demoEnv() {
  const [server, email, password] = ENV.map((n) => process.env[n]);
  if (!server || !email || !password) return undefined;
  return { server: server.replace(/\/+$/, ""), email, password };
}

export type Key = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Enter" | "Escape";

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

const KEPT = resolve(import.meta.dirname, "../build/e2e-tokens.json");

/**
 * The adult's device from the last run, signed in again only when the server rejects its token:
 * a client cannot delete its device, so each sign-in would add one to the household for good.
 */
export async function adult(env: NonNullable<ReturnType<typeof demoEnv>>): Promise<Api> {
  const key = `${env.server} ${env.email}`;
  const kept: Record<string, string> = existsSync(KEPT)
    ? JSON.parse(readFileSync(KEPT, "utf8"))
    : {};
  if (kept[key]) {
    const api = client(env.server, kept[key]);
    if ((await api.GET("/me")).response.ok) return api;
  }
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
  kept[key] = token;
  mkdirSync(dirname(KEPT), { recursive: true });
  writeFileSync(KEPT, JSON.stringify(kept), { mode: 0o600 });
  chmodSync(KEPT, 0o600);
  return client(env.server, token);
}

export interface Demo {
  /** The demo server's origin. */
  server: string;
  /** Approves code as the adult; the TV's next poll signs it in. */
  approve(code: string): Promise<void>;
  /** Refuses code, so its link stops counting toward the server's limit of pending links. */
  deny(code: string): Promise<void>;
}

/** Playwright's test with `demo`, which skips the test while the demo is not configured. */
export const test = base.extend<{ demo: Demo }>({
  demo: async ({ page }, use, info) => {
    const env = demoEnv();
    info.skip(!env, NO_DEMO);
    const api = await adult(env!);
    const links: string[] = [];
    await use({
      server: env!.server,
      approve: async (code) => {
        const link = await ok(api.POST("/link/{code}/approve", { params: { path: { code } } }));
        links.push(link.id);
      },
      deny: async (code) => {
        await ok(api.POST("/link/{code}/deny", { params: { path: { code } } }));
        const decided = await ok(api.GET("/household/device-links", {}));
        links.push(...decided.items.filter((l) => l.code === code).map((l) => l.id));
      },
    });
    // Links first, so the TV cannot collect a token after its device is signed out.
    for (const linkId of links)
      await ok(api.DELETE("/household/device-links/{linkId}", { params: { path: { linkId } } }));
    const token = await page.evaluate(() => localStorage.getItem("rabbit-ears.token"));
    if (token) {
      const tv = client(env!.server, token);
      await ok(tv.POST("/auth/sign-out"));
      expect((await tv.GET("/me")).response.status, "the TV's device is signed out").toBe(401);
    }
  },
});

const SHOTS = resolve(import.meta.dirname, "../screenshots/tv");

/** Writes screenshots/tv/<name>.png once every image in view has loaded. */
export async function shoot(page: Page, name: string) {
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
