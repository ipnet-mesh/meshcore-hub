import { expect, test } from "@playwright/test";

// Pages in the desktop menu, by the group that holds them.
const NAV_LINKS = ["/dashboard", "/map"];
const NAV_GROUPS = {
  Network: ["/nodes", "/repeaters", "/routes"],
  Activity: ["/advertisements", "/messages", "/channels", "/packets"],
  Community: ["/members", "/pages/about"],
};

test.describe("global", () => {
  test("all navigation links work", async ({ page }) => {
    await page.goto("/");
    const nav = page.locator(".navbar-center");
    const navLinks = nav.getByTestId("nav-link");
    await expect(navLinks).toHaveCount(NAV_LINKS.length);
    await expect(nav.getByTestId("nav-group")).toHaveCount(
      Object.keys(NAV_GROUPS).length,
    );

    for (const href of NAV_LINKS) {
      const link = nav.locator(`[data-nav-href="${href}"]`);
      await link.click();
      await expect(page).toHaveURL(new RegExp(href));
      await expect(link).toHaveClass(/active/);
    }

    for (const [name, hrefs] of Object.entries(NAV_GROUPS)) {
      const group = nav.getByRole("button", { name });
      for (const href of hrefs) {
        await group.click();
        await expect(navLinks).toHaveCount(NAV_LINKS.length + hrefs.length);
        await nav.locator(`[data-nav-href="${href}"]`).click();
        await expect(page).toHaveURL(new RegExp(href));
        await expect(navLinks).toHaveCount(NAV_LINKS.length);
        await expect(group).toHaveClass(/active/);
      }
    }

    // The logo is the way home.
    await page.locator(".navbar-start a").click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("footer renders network name and attribution", async ({ page }) => {
    await page.goto("/");

    const footer = page.locator("footer");
    await expect(footer).toBeVisible();
    // Network name comes from __APP_CONFIG__ (NETWORK_NAME=Test Network).
    await expect(footer.getByText("Test Network")).toBeVisible();
    // Hub attribution link.
    await expect(
      footer.getByRole("link", { name: "MeshCore Hub" }),
    ).toBeVisible();
    // Tagline (i18n key footer.tagline).
    await expect(
      footer.getByText("Off-Grid, Open-Source Encrypted Messaging"),
    ).toBeVisible();
  });

  test("dark/light toggle works and persists", async ({ page }) => {
    await page.goto("/");
    // The checkbox itself is visually hidden by daisyUI's swap; click the label.
    const toggle = page.getByTestId("theme-toggle");
    const toggleControl = page.locator("label.swap");
    const html = page.locator("html");

    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(toggle).not.toBeChecked();

    await toggleControl.click();
    await expect(html).toHaveAttribute("data-theme", "light");
    await expect(toggle).toBeChecked();

    await page.reload();
    await expect(html).toHaveAttribute("data-theme", "light");

    await page.locator("label.swap").click();
    await expect(html).toHaveAttribute("data-theme", "dark");

    await page.reload();
    await expect(html).toHaveAttribute("data-theme", "dark");
  });
});
