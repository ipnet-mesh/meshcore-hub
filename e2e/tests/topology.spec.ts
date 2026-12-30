import { expect, test } from "@playwright/test";
import { expectListLoaded, openFilters } from "../utils/helpers";

// Seeded packets all cross A1FA -> B2B0 -> C3C0 (see seed_data.py PATH_HOPS).
const BRAVO_KEY = "b2b0" + "0".repeat(60);

test.describe("topology", () => {
  test("repeaters are ranked and link to their packets", async ({ page }) => {
    await page.goto("/repeaters");
    await expectListLoaded(page);
    // A1FA only matches a chat node, which cannot relay, so it is unknown.
    await expect(page.getByTestId("list-row")).toHaveCount(2);
    await openFilters(page);
    await page.getByTestId("show-unknown").click();
    await expect(page).toHaveURL(/include_unknown=true/);
    await expect(page.getByTestId("list-row")).toHaveCount(3);

    const bravo = page.getByTestId("list-row").filter({ hasText: "Bravo Node" });
    await expect(bravo).toContainText("Exact");
    await bravo.locator('a[href="/packets?path_node=B2B0"]').click();
    await expect(page).toHaveURL(/path_node=B2B0/);
    await expectListLoaded(page);
  });

  test("path filter excludes packets that took another route", async ({
    page,
  }) => {
    await page.goto("/packets?path_node=FFFF");
    await expect(page.getByText("No packets found").last()).toBeVisible();
  });

  test("node page shows relay neighbours", async ({ page }) => {
    await page.goto(`/nodes/${BRAVO_KEY}`);
    const card = page.getByTestId("relay-activity");
    await expect(card).toContainText("Charlie Node");
  });

  test("map links can be toggled", async ({ page }) => {
    await page.goto("/map");
    await openFilters(page);
    await expect(page.getByTestId("links-legend")).toHaveCount(0);
    await page.getByTestId("show-links").check();
    await expect(page.getByTestId("links-legend")).toBeVisible();
    await page.getByTestId("show-links").uncheck();
    await expect(page.getByTestId("links-legend")).toHaveCount(0);
  });
});
