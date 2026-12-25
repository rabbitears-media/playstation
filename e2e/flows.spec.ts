// What a person does on the TV, by key presses only, against the demo server: signing in with a
// code, a movie from Home to its page and its player and back, and Search's Play key.
import { expect, type Page } from "@playwright/test";
import { moveTo, press, sessionEnd, signIn, test, typeText, videoAt, type Demo } from "./support";

// A title may start only once the player has given up on the plan's first stream, which takes
// hls.js's retries most of a minute, and the server has answered with the next.
test.slow();

/** Who's watching to Home as the adult. */
async function browse(page: Page, demo: Demo) {
  await moveTo(page.getByTestId(`profile-${demo.profileId}`));
  await press(page, "Enter");
  const home = page.getByTestId("home");
  await expect(home.locator('[data-testid^="row-"] [data-testid^="tile-"]').first()).toBeVisible();
  return home;
}

/**
 * The first movie tile on Home outside Continue watching that the profile has not started, so its
 * page offers Play from the start and putting its watch state back is forgetting it.
 */
async function freshMovie(page: Page, demo: Demo) {
  const tiles = page
    .getByTestId("home")
    .locator(
      '[data-testid^="row-"]:not([data-testid="row-continue_watching"]) [data-testid^="tile-"]',
    );
  for (const tile of await tiles.all()) {
    const id = (await tile.getAttribute("data-testid"))!.slice("tile-".length);
    const item = await demo.adult.GET("/items/{itemId}", { params: { path: { itemId: id } } });
    if (item.data?.kind !== "movie") continue;
    const state = await demo.adult.GET("/profiles/{profileId}/watch-state/{itemId}", {
      params: { path: { profileId: demo.profileId, itemId: id } },
    });
    if (state.response.status === 404)
      return { id, title: (await tile.getAttribute("aria-label"))!, tile };
  }
  throw new Error("Home shows no movie the adult has not started");
}

test("a movie plays from Home, and Back returns to its page, then Home", async ({ page, demo }) => {
  await signIn(page, demo);
  const home = await browse(page, demo);
  const movie = await freshMovie(page, demo);
  await demo.keep(movie.id);

  await moveTo(movie.tile);
  await press(page, "Enter");
  const detail = page.getByTestId("detail");
  await expect(detail.getByRole("heading", { level: 1 })).toContainText(movie.title);
  await expect(detail.getByTestId("play")).toBeFocused();
  await expect(detail.getByTestId("play")).toHaveText("Play");

  await press(page, "Enter");
  await expect(page.getByTestId("player")).toBeVisible();
  await expect
    .poll(() => videoAt(page), { message: "the video plays", timeout: 60_000 })
    .toBeGreaterThan(2);

  const ended = sessionEnd(page);
  await press(page, "Escape");
  await expect(detail.getByTestId("play")).toBeFocused();
  await ended;
  await press(page, "Escape");
  await expect(home).toBeVisible();
  await expect(movie.tile).toBeFocused();
});

test("Search takes typed text, and a result's Play key plays it", async ({ page, demo }) => {
  await signIn(page, demo);
  await browse(page, demo);
  const movie = await freshMovie(page, demo);
  await demo.keep(movie.id);

  await moveTo(page.getByTestId("tab-search"));
  const search = page.getByTestId("search");
  await expect(search).toBeVisible();
  await typeText(page, movie.title);
  await expect(search.locator(".entry")).toHaveText(movie.title);
  const result = search.getByTestId(`tile-${movie.id}`);
  await expect(result).toBeVisible();
  await moveTo(result);

  // Straight to the player, as from the result's page's Play.
  await press(page, "MediaPlayPause");
  await expect(page.getByTestId("player")).toBeVisible();
  await expect
    .poll(() => videoAt(page), { message: "the video plays", timeout: 60_000 })
    .toBeGreaterThan(2);

  const ended = sessionEnd(page);
  await press(page, "Escape");
  await expect(result).toBeFocused();
  await ended;
});
