import { expect, test } from "@playwright/test";
import { expectListLoaded } from "../utils/helpers";

const ALPHA_KEY = "a1fa" + "0".repeat(60);

test.describe("cross-links", () => {
  test("lead from a message to its packet, sender, route and map position", async ({
    page,
  }) => {
    await page.goto("/messages?channel_idx=17");
    await expectListLoaded(page);
    await page.getByTestId("list-row").first().locator("td").nth(1).click();
    await expect(page).toHaveURL(/\/packets\/hash\//);

    await page
      .locator("main")
      .getByRole("link", { name: "Alpha Node", exact: true })
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp(`/nodes/${ALPHA_KEY}`));

    await page.getByRole("link", { name: /Alpha Site.*Bravo Site/ }).click();
    await expect(page.getByTestId("route-detail")).toBeVisible();

    await page
      .getByTestId("route-detail")
      .getByRole("link", { name: /Alpha Node/ })
      .first()
      .click();
    await page
      .getByTestId("node-links")
      .getByRole("link", { name: "Show on map" })
      .click();
    await expect(page).toHaveURL(new RegExp(`/map\\?node=${ALPHA_KEY}`));
    await expect(page.locator(".leaflet-popup")).toContainText("Alpha Node");

    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/nodes/${ALPHA_KEY}`));
  });
});
