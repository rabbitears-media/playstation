import { expect } from "@playwright/test";
import { connect, linkCode, test } from "./support";

test("a fresh app boots to Connect", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("connect")).toBeVisible();
});

test("connecting to the demo server leads to Sign in with a link code", async ({ page, demo }) => {
  await connect(page, demo.server);
  await expect(page.getByTestId("sign-in")).toBeVisible();
  await demo.deny(await linkCode(page));
});
