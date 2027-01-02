import { expect, test } from "@playwright/test";
import { expectListLoaded, openFilters } from "../utils/helpers";

const ALPHA_KEY = "a1fa" + "0".repeat(60);

test.describe("search and filters", () => {
  test("global search finds a node from any page", async ({ page }) => {
    await page.goto("/messages");
    await expectListLoaded(page);
    await page.keyboard.press("Control+k");
    const dialog = page.getByTestId("global-search");
    await dialog.getByRole("combobox").fill("Alpha Node");
    await expect(
      dialog.getByTestId("search-result").filter({ hasText: "Alpha Node" }).first(),
    ).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/nodes/${ALPHA_KEY}`));
    await expect(dialog).toHaveCount(0);
  });

  test("date filter survives a reload and can be removed", async ({ page }) => {
    await page.goto("/messages");
    await expectListLoaded(page);
    await openFilters(page);
    await page.locator('select[name="period"]').selectOption("24h");
    await expect(page).toHaveURL(/period=24h/);
    await page.reload();
    const chip = page.getByTestId("active-filter-period");
    await expect(chip).toContainText("Last 24 hours");
    await chip.getByRole("link").click();
    await expect(page).not.toHaveURL(/period=/);
  });

  test("an empty result offers to clear the filters", async ({ page }) => {
    await page.goto("/messages?search=NoMatchToBeFound&sort=time&order=asc");
    await page.locator('[data-testid="clear-filters"]:visible').click();
    await expectListLoaded(page);
    await expect(page).toHaveURL(/order=asc/);
  });

  test("page size changes the number of rows", async ({ page }) => {
    await page.goto("/packets");
    await expect(page.getByTestId("list-row")).toHaveCount(20);
    await page.getByTestId("page-size").selectOption("50");
    await expect(page.getByTestId("list-row")).toHaveCount(40);
  });

  test("repeaters can be searched and keep their rank", async ({ page }) => {
    await page.goto("/repeaters?search=Charlie");
    await expect(page.getByTestId("list-row")).toHaveCount(1);
    await expect(page.getByTestId("list-row")).toContainText("Charlie Node");
  });
});
