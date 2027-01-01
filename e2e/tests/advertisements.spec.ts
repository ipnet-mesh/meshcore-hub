import { expect, test } from "@playwright/test";
import {
  countApiCalls,
  expectListLoaded,
  openFilters,
  openObserverFilter,
} from "../utils/helpers";

const ALPHA_KEY = "a1fa" + "0".repeat(60);

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

test.describe("advertisements", () => {
  test("filter options work", async ({ page }) => {
    await page.goto("/advertisements");
    await expectListLoaded(page);
    const table = page.locator("table");

    await openFilters(page);
    await page.locator('select[name="route_type"]').selectOption("all");
    await page.getByRole("button", { name: "Filter" }).click();
    await expect(page).toHaveURL(/route_type=all/);
    await expect(table.getByText("Charlie Node").first()).toBeVisible();

    await openFilters(page);
    await page.locator('input[name="search"]').fill("Bravo");
    await page.getByRole("button", { name: "Filter" }).click();
    await expect(page).toHaveURL(/search=Bravo/);
    // Two Bravo adverts (one per observer); toHaveCount auto-waits out the refetch.
    await expect(page.getByTestId("list-row")).toHaveCount(2);
    await expect(table.getByText("Alpha Node")).toHaveCount(0);
  });

  test("feed link points at the adverts RSS feed", async ({ page }) => {
    await page.goto("/advertisements");
    await expectListLoaded(page);
    const feedLink = page.getByTestId("feed-link");
    await expect(feedLink).toHaveAttribute("href", "/feeds/adverts.xml");

    await feedLink.click();
    await expect(page).toHaveURL(/\/feeds\/adverts\.xml$/);
    // Chromium wraps raw XML in <pre> and HTML-escapes tags; innerText gives
    // us the unescaped RSS XML.
    const content = await page.locator("pre").innerText();
    expect(content).toContain("<rss");
    expect(content).toContain("Alpha Node");
    expect(content).toContain("/packets/hash/");
  });

  test("auto-refresh works and can be paused", async ({ page }) => {
    await page.goto("/advertisements");
    await expectListLoaded(page);

    const toggle = page.getByTestId("auto-refresh-toggle");
    await expect(toggle).toBeChecked();

    const active = await countApiCalls(page, "/api/v1/advertisements?", 5000);
    expect(active).toBeGreaterThanOrEqual(2);

    await toggle.click();
    await expect(toggle).not.toBeChecked();
    const paused = await countApiCalls(page, "/api/v1/advertisements?", 4500);
    expect(paused).toBe(0);
  });

  test("table row actions work", async ({ page }) => {
    await page.goto("/advertisements");
    await expectListLoaded(page);
    const table = page.locator("table");

    await table.getByRole("link", { name: "Alpha Node" }).first().click();
    await expect(page).toHaveURL(new RegExp(`/nodes/${ALPHA_KEY}`));
    await page.goBack();
    await expectListLoaded(page);

    // Click a plain-text cell (Time): node links and copyable keys
    // stopPropagation / have their own handlers.
    await page.getByTestId("list-row").first().locator("td").nth(3).click();
    await expect(page).toHaveURL(/\/packets\/hash\//);

    await page.goto("/advertisements");
    await expectListLoaded(page);
    const copyable = table.locator('code[title="Click to copy"]').first();
    await copyable.click();
    await expect(page.getByText("Copied!").first()).toBeVisible();
  });

  test("observers filter the list and are remembered", async ({ page }) => {
    await page.goto("/advertisements");
    await expectListLoaded(page);
    await expect(page.getByTestId("list-row")).toHaveCount(5);

    let filter = await openObserverFilter(page);
    // Two area codes and four observers.
    await expect(filter.getByRole("checkbox")).toHaveCount(6);
    await filter.getByLabel("North Observer 1").check();
    await expect(page.getByTestId("list-row")).toHaveCount(2);
    await filter.getByLabel("South Observer 2").check();
    await expect(page.getByTestId("list-row")).toHaveCount(3);

    await page.reload();
    await expect(page.getByTestId("multi-select")).toContainText("2 selected");
    await expect(page.getByTestId("list-row")).toHaveCount(3);

    // A code covers all its observers and limits the list to them.
    filter = await openObserverFilter(page);
    await filter.getByRole("button", { name: "Clear" }).click();
    await expect(page.getByTestId("list-row")).toHaveCount(5);
    await filter.getByLabel("STN").check();
    await expect(page.getByTestId("list-row")).toHaveCount(3);
    await expect(filter.getByRole("checkbox")).toHaveCount(4);
    await expect(filter.getByLabel("North Observer 1")).toHaveCount(0);

    // Picking an observer narrows the region further.
    await filter.getByLabel("South Observer 2").check();
    await expect(page.getByTestId("list-row")).toHaveCount(1);

    await page.keyboard.press("Escape");
    await expect(filter).toBeHidden();
  });
});
