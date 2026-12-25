// The TV store screenshots, numbered as the other TV clients' sets: the adult's Home with the movie
// in progress as its hero, the movie's page, its player paused at the resume point, and Who's
// watching. Now playing (04), Stations (06) and Watch Together (07) are not in this app.
import { ok } from "@rabbit-ears/core/api";
import { expect } from "@playwright/test";
import { press, sessionEnd, shoot, signIn, test, trackFetches, videoAt } from "./support";

// The demo's movie and where it resumes; another server names its own.
const MOVIE = process.env.SCREENSHOTS_MOVIE || "Sprite Fright";
const RESUME_MS = Number(process.env.SCREENSHOTS_RESUME_MS || 168_000);

test("the TV store screenshots", async ({ page, demo }) => {
  const api = demo.adult;
  const found = await ok(api.GET("/search", { params: { query: { q: MOVIE } } }));
  const movie = found.movies.find((m) => (m.metadata?.title || m.parsedTitle) === MOVIE);
  expect(movie, `the server has ${MOVIE}`).toBeDefined();
  const item = await ok(api.GET("/items/{itemId}", { params: { path: { itemId: movie!.id } } }));
  // Most recently played, so Continue watching's first: Home's hero.
  await demo.keep(movie!.id);
  await ok(
    api.PUT("/profiles/{profileId}/watch-state/{itemId}", {
      params: { path: { profileId: demo.profileId, itemId: movie!.id } },
      body: { watched: false, positionMs: RESUME_MS, editionId: item.editions?.[0]?.id },
    }),
  );

  // 05 Who's watching, as a new sign-in shows it.
  await trackFetches(page);
  await signIn(page, demo);
  const profile = page.getByTestId(`profile-${demo.profileId}`);
  await expect(profile).toBeFocused();
  await shoot(page, "05-whos-watching");

  // 01 Home, its hero the movie in progress, with focus on Resume.
  await press(page, "Enter");
  const home = page.getByTestId("home");
  await expect(home.getByRole("heading", { level: 1 })).toHaveText(MOVIE);
  await press(page, "ArrowDown");
  await expect(home.getByRole("button", { name: "Resume", exact: true })).toBeFocused();
  await shoot(page, "01-home");

  // 02 The movie's page, from the hero's Details beside Resume.
  await press(page, "ArrowRight");
  await press(page, "Enter");
  const detail = page.getByTestId("detail");
  await expect(detail.getByRole("heading", { level: 1 })).toContainText(MOVIE);
  await expect(detail.getByTestId("play")).toBeFocused();
  await expect(detail.getByTestId("play")).toHaveText("Resume");
  await shoot(page, "02-movie-details");

  // 03 The player, paused at the resume point with its controls showing.
  await press(page, "Enter");
  await expect
    .poll(() => videoAt(page), {
      message: "the video plays from the resume point",
      timeout: 60_000,
    })
    .toBeGreaterThan(RESUME_MS / 1000 + 1);
  await press(page, "MediaPlayPause");
  const controls = page.getByTestId("player-controls");
  await expect(controls).toContainText("Paused");
  await expect(controls).not.toHaveClass(/faded/);
  await shoot(page, "03-player");

  const ended = sessionEnd(page);
  await press(page, "Escape");
  await expect(detail).toBeVisible();
  await ended;
});
