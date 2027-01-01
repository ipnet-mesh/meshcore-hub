import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { AppConfigProvider } from "@/context/AppConfigContext";
import { Navbar } from "@/components/Navbar";
import { makeConfig } from "@/test/makeConfig";
import type { AppConfig } from "@/types/config";

function renderNavbar(config: AppConfig, path = "/") {
  return render(
    <AppConfigProvider config={config}>
      <MemoryRouter initialEntries={[path]}>
        <Navbar />
      </MemoryRouter>
    </AppConfigProvider>,
  );
}

const ABOUT = { slug: "about", title: "About Us", url: "/pages/about", menu_order: 1 };
const labelCount = (label: string) => screen.queryAllByText(label).length;
const group = (name: string) => screen.getByRole("button", { name });
const links = () =>
  screen.queryAllByTestId("nav-link").map((l) => l.getAttribute("data-nav-href"));

describe("Navbar menu", () => {
  it("groups related pages", () => {
    renderNavbar(makeConfig({ custom_pages: [ABOUT] }));
    expect(links()).toEqual(["/dashboard", "/map"]);
    for (const [name, pages] of [
      ["nav.network", ["/nodes", "/repeaters", "/routes"]],
      ["nav.activity", ["/advertisements", "/messages", "/channels", "/packets"]],
      ["nav.community", ["/members", "/pages/about"]],
    ] as const) {
      fireEvent.click(group(name));
      expect(links()).toEqual(["/dashboard", "/map", ...pages]);
      fireEvent.click(group(name));
    }
  });

  it("closes a group after choosing a page, and highlights the group", () => {
    renderNavbar(makeConfig());
    expect(group("nav.network")).not.toHaveClass("active");
    fireEvent.click(group("nav.network"));
    fireEvent.click(screen.getByText("entities.nodes"));
    expect(group("nav.network")).toHaveAttribute("aria-expanded", "false");
    expect(group("nav.network")).toHaveClass("active");
  });

  it("highlights the group on a page below one of its links", () => {
    renderNavbar(makeConfig(), "/nodes/abc");
    expect(group("nav.network")).toHaveClass("active");
    expect(group("nav.activity")).not.toHaveClass("active");
  });

  it("links directly to the only page of a group and drops empty groups", () => {
    renderNavbar(
      makeConfig({
        features: {
          nodes: false,
          topology: false,
          advertisements: false,
          messages: false,
          channels: false,
          packets: false,
        },
      }),
    );
    expect(links()).toEqual(["/dashboard", "/map", "/routes", "/members"]);
    expect(screen.queryAllByTestId("nav-group")).toHaveLength(0);
  });

  it("hides custom pages when the pages feature is disabled", () => {
    renderNavbar(
      makeConfig({ features: { pages: false }, custom_pages: [ABOUT] }),
    );
    expect(labelCount("About Us")).toBe(0);
    expect(links()).toContain("/members");
  });
});

describe("Navbar auth gating", () => {
  it("shows the login button when OIDC is enabled and not in maintenance", () => {
    renderNavbar(makeConfig({ oidc_enabled: true }));
    expect(labelCount("auth.login")).toBeGreaterThan(0);
  });

  it("hides auth when OIDC is disabled", () => {
    renderNavbar(makeConfig({ oidc_enabled: false }));
    expect(labelCount("auth.login")).toBe(0);
  });

  it("hides auth in maintenance mode even when OIDC is enabled", () => {
    renderNavbar(
      makeConfig({ oidc_enabled: true, system_maintenance: true }),
    );
    expect(labelCount("auth.login")).toBe(0);
  });
});
