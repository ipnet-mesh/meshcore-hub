import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/charts/Charts", () => ({
  ActivityChart: () => null,
  TrendLineChart: () => null,
  StackedBarChart: () => null,
  RoutesTrendChart: () => null,
  RouteDetailStrip: () => null,
}));

import { HomePage as Home } from "@/pages/Home";
import { renderWithProviders } from "@/test/renderWithProviders";
import { makeConfig } from "@/test/makeConfig";
import * as api from "@/utils/api";

const STATS = {
  node_count: 42,
  message_count: 100,
  packet_count: 500,
  channel_count: 3,
  observer_count: 5,
  route_count: 2,
};

function mockHomeApi() {
  vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
    if (path.includes("/dashboard/stats")) return STATS;
    if (path.includes("/dashboard/activity")) return { data: [] };
    if (path.includes("/dashboard/message-activity")) return { data: [] };
    throw new Error(`Unexpected: ${path}`);
  });
}

describe("Home", () => {
  it("shows a loading state before data resolves", () => {
    vi.spyOn(api, "apiGet").mockReturnValue(new Promise(() => {}));
    renderWithProviders(<Home />);
    expect(document.querySelector(".loading-spinner")).not.toBeNull();
  });

  it("renders stat cards after data resolves", async () => {
    mockHomeApi();
    renderWithProviders(<Home />);
    await waitFor(() => {
      expect(document.querySelector(".loading-spinner")).toBeNull();
    });
  });

  it("renders without error when all features are disabled", async () => {
    mockHomeApi();
    renderWithProviders(<Home />, {
      config: makeConfig({ features: { dashboard: false, nodes: false, map: false } }),
    });
    await waitFor(() => {
      expect(document.querySelector(".loading-spinner")).not.toBeNull();
    });
  });

  const ALL = [
    "/dashboard", "/nodes", "/advertisements", "/routes", "/repeaters", "/channels",
    "/messages", "/packets", "/map", "/members",
  ];
  const hrefs = (selector: string) =>
    [...document.querySelectorAll(selector)].map((el) =>
      el.getAttribute("data-hero-href"),
    );
  const LARGE = '[data-hero-size="large"]';

  it("links every enabled section, with four shown large", async () => {
    mockHomeApi();
    renderWithProviders(<Home />);
    await screen.findAllByTestId("hero-card");
    expect(hrefs('[data-testid="hero-card"]').sort()).toEqual([...ALL].sort());
    expect(hrefs(LARGE)).toEqual(["/dashboard", "/nodes", "/messages", "/map"]);
  });

  it("backfills large tiles when a primary section is disabled", async () => {
    mockHomeApi();
    renderWithProviders(<Home />, {
      config: makeConfig({ features: { map: false, dashboard: false } }),
    });
    await screen.findAllByTestId("hero-card");
    expect(hrefs(LARGE)).toEqual([
      "/nodes", "/messages", "/advertisements", "/routes",
    ]);
    expect(hrefs('[data-testid="hero-card"]')).toHaveLength(ALL.length - 2);
  });
});
