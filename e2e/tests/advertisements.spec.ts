import { expect, test } from "@playwright/test";
import { countApiCalls, expectListLoaded, openFilters } from "../utils/helpers";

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
    await expect(page.getByTestId("observer-filter")).toHaveCount(4);
    await expect(page.getByTestId("list-row")).toHaveCount(5);

    const north = page.getByRole("button", { name: "North Observer 1" });
    await north.click();
    await expect(north).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("list-row")).toHaveCount(2);

    await page.getByRole("button", { name: "South Observer 2" }).click();
    await expect(page.getByTestId("list-row")).toHaveCount(3);

    await page.reload();
    await expect(north).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("list-row")).toHaveCount(3);

    // A code covers all its observers, and adds to any picked by name.
    await page.getByTestId("observer-all").click();
    await page.getByTestId("observer-iata").filter({ hasText: "STN" }).click();
    await expect(page.getByTestId("list-row")).toHaveCount(3);
    await north.click();
    await expect(page.getByTestId("list-row")).toHaveCount(5);

    await page.getByTestId("observer-all").click();
    await expect(page.getByTestId("list-row")).toHaveCount(5);
  });
});
