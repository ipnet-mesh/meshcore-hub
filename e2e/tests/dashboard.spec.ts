import { expect, test } from "@playwright/test";

test.describe("dashboard", () => {
  test("all widgets render", async ({ page }) => {
    await page.goto("/dashboard");
    const main = page.locator("main");

    await expect(main.getByRole("heading", { name: "Dashboard" })).toBeVisible();

    for (const title of [
      "Nodes",
      "Adverts",
      "Messages",
      "Packets",
      "Packet Types",
      "Path Bytes",
      "Node Activity",
      "Records",
      "Busiest Hours",
      "Messages by Channel",
      "Most Active Nodes",
      "Route Health",
      "Route Trends",
      "Recent Adverts",
      "Recent Channel Messages",
    ]) {
      await expect(main.getByText(title, { exact: true }).first()).toBeVisible();
    }

    expect(await page.locator("canvas").count()).toBeGreaterThanOrEqual(5);

    await expect(main.getByText("Alpha Site")).toBeVisible();
    await expect(main.getByText("Bravo Site").first()).toBeVisible();

    await expect(main.getByText("Alpha Node").first()).toBeVisible();
    await expect(
      main.locator('a[href^="/nodes/"]').first(),
    ).toBeVisible();
  });

  test("range applies to the whole page and can be shared", async ({ page }) => {
    await page.goto("/dashboard");
    const lead = page.getByTestId("dashboard-lead");
    // 90 packets in each of two hours a day
    await expect(lead).toContainText("1,260");

    await page.getByRole("button", { name: "30 days" }).click();
    await expect(page).toHaveURL(/range=30d/);
    await expect(lead).toContainText("5,400");

    await page.reload();
    await expect(lead).toContainText("5,400");

    // Only 40 days have been recorded.
    await page.getByRole("button", { name: "All", exact: true }).click();
    await expect(lead).toContainText("7,200");
    await expect(lead).toContainText("Since");
  });
});
