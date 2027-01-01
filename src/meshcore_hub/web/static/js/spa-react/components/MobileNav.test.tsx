import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MobileNav } from "@/components/MobileNav";
import { makeConfig } from "@/test/makeConfig";
import { renderWithProviders } from "@/test/renderWithProviders";

const toggle = () => screen.getByRole("button", { name: "nav.menu" });

function openMenu(config = makeConfig()) {
  renderWithProviders(<MobileNav />, { config });
  fireEvent.click(toggle());
}
const hrefs = () =>
  screen.getAllByTestId("nav-link").map((l) => l.getAttribute("data-nav-href"));

describe("MobileNav", () => {
  it("shows every link at once, under group headings", () => {
    openMenu();
    expect(hrefs()).toEqual([
      "/",
      "/dashboard",
      "/map",
      "/members",
      "/nodes",
      "/repeaters",
      "/routes",
      "/advertisements",
      "/messages",
      "/channels",
      "/packets",
    ]);
    const network = screen.getByRole("region", { name: "nav.network" });
    expect(within(network).getAllByRole("link")).toHaveLength(3);
  });

  it("hides links for disabled features", () => {
    openMenu(makeConfig({ features: { map: false, members: false } }));
    expect(hrefs()).not.toContain("/map");
    expect(hrefs()).not.toContain("/members");
  });

  it("closes after choosing a page", () => {
    openMenu();
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByText("entities.messages"));
    expect(screen.queryByTestId("mobile-nav-menu")).toBeNull();
  });
});
