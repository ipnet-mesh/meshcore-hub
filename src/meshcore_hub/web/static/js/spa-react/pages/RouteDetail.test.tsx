import { fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/charts/Charts", () => ({
  RouteDetailStrip: () => null,
}));

import { RouteDetailPage } from "@/pages/RouteDetail";
import { makeConfig } from "@/test/makeConfig";
import { renderWithProviders } from "@/test/renderWithProviders";
import * as api from "@/utils/api";

const ALPHA = "a".repeat(64);
const NORTH = "b".repeat(64);
const ROUTE = {
  id: "r1",
  from_label: "A",
  to_label: "B",
  enabled: true,
  match_width: 1,
  created_by: "me",
  route_nodes: [{ node_id: "n1", public_key: ALPHA, name: "Alpha" }],
  route_observers: [],
  contributing_observers: [
    { node_id: "n2", public_key: NORTH, name: "North", match_count: 2 },
  ],
  recent_matches: [
    {
      packet_hash: "H1",
      received_at: "2026-01-01T00:00:00Z",
      hops: [{ node_hash: "AA" }],
    },
  ],
};

function renderPage(config = makeConfig()) {
  window.__APP_CONFIG__ = config;
  renderWithProviders(
    <Routes>
      <Route path="/routes" element={<p>all routes</p>} />
      <Route path="/routes/:id" element={<RouteDetailPage />} />
    </Routes>,
    { route: "/routes/r1", config },
  );
}

describe("RouteDetailPage", () => {
  const original = window.__APP_CONFIG__;
  beforeEach(() => {
    vi.spyOn(api, "apiGet").mockImplementation(async (path) =>
      path.endsWith("/history") ? { data: [] } : ROUTE,
    );
  });
  afterEach(() => {
    window.__APP_CONFIG__ = original;
  });

  it("links path nodes, observers and recent packets", async () => {
    renderPage();
    expect(await screen.findByRole("link", { name: /Alpha/ })).toHaveAttribute(
      "href",
      `/nodes/${ALPHA}`,
    );
    expect(screen.getByRole("link", { name: "North" })).toHaveAttribute(
      "href",
      `/nodes/${NORTH}`,
    );
    expect(
      screen
        .getAllByRole("link")
        .some((link) => link.getAttribute("href") === "/packets/hash/H1"),
    ).toBe(true);
    expect(screen.getByTestId("path-hop")).toHaveAttribute("data-hash", "aa");
    expect(screen.queryByTestId("edit-route")).toBeNull();
  });

  it("lets the owner delete it, then returns to the list", async () => {
    const remove = vi.spyOn(api, "apiDelete").mockResolvedValue(undefined);
    renderPage(
      makeConfig({
        oidc_enabled: true,
        roles: ["operator"],
        user: { sub: "me" },
      }),
    );
    fireEvent.click(await screen.findByTestId("delete-route"));
    const buttons = screen.getAllByRole("button", {
      name: "common.delete",
      hidden: true,
    });
    fireEvent.click(buttons[buttons.length - 1]);
    expect(await screen.findByText("all routes")).toBeInTheDocument();
    expect(remove).toHaveBeenCalledWith("/api/v1/routes/r1");
  });

  it("says so when the route is gone", async () => {
    vi.spyOn(api, "apiGet").mockRejectedValue(new Error("API error: 404"));
    renderPage();
    await waitFor(() =>
      expect(screen.getByText("routes.not_found")).toBeInTheDocument(),
    );
  });
});
