import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-leaflet", () => ({
  MapContainer: ({ children }: { children: ReactNode }) => (
    <div data-testid="mock-map">{children}</div>
  ),
  TileLayer: () => null,
  Marker: () => <div data-testid="map-marker" />,
  Popup: () => null,
  Polyline: () => <div data-testid="map-link" />,
  useMap: () => ({ fitBounds: () => {}, latLngToContainerPoint: () => ({ x: 0, y: 0 }) }),
}));

vi.mock("react-leaflet-cluster", () => ({
  default: ({ children }: { children: ReactNode }) => (
    <div data-testid="cluster-group">{children}</div>
  ),
}));

vi.mock("leaflet.markercluster", () => ({}));

vi.mock("leaflet", () => ({
  canvas: () => ({}),
  divIcon: () => ({}),
  latLngBounds: () => ({}),
  point: () => ({}),
}));

import { MapPage } from "@/pages/MapPage";
import { renderWithProviders } from "@/test/renderWithProviders";
import * as api from "@/utils/api";

const MAP_DATA = {
  nodes: [
    {
      public_key: "a".repeat(64),
      name: "MapNode",
      adv_type: "chat",
      lat: 40.7,
      lon: -74.0,
      last_seen: "2024-01-01T00:00:00Z",
      is_adopted: false,
      role: null,
      owner: null,
    },
  ],
  center: null,
  adopted_center: null,
  debug: { total_nodes: 1, nodes_with_coords: 1, error: null },
  profiles: [],
};

describe("MapPage", () => {
  it("shows a loading state before data resolves", () => {
    vi.spyOn(api, "apiGet").mockReturnValue(new Promise(() => {}));
    renderWithProviders(<MapPage />);
    expect(document.querySelector(".loading-spinner")).not.toBeNull();
  });

  it("renders the map after data resolves", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue(MAP_DATA);
    renderWithProviders(<MapPage />);
    await waitFor(() => {
      expect(screen.getByTestId("mock-map")).toBeInTheDocument();
    });
    expect(
      screen.getByRole("heading", { name: "entities.map" }).querySelector("svg"),
    ).not.toBeNull();
  });

  it("renders node markers inside the cluster group", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue(MAP_DATA);
    renderWithProviders(<MapPage />);
    const group = await screen.findByTestId("cluster-group");
    expect(
      within(group).getAllByTestId("map-marker").length,
    ).toBeGreaterThan(0);
  });

  it("shows an error on fetch failure", async () => {
    vi.spyOn(api, "apiGet").mockRejectedValue(new Error("map error"));
    const { container } = renderWithProviders(<MapPage />);
    await waitFor(() => {
      expect(container.querySelector(".alert-error")).not.toBeNull();
    });
  });

  it("draws links only when enabled, and only between shown nodes", async () => {
    const other = { ...MAP_DATA.nodes[0], public_key: "b".repeat(64) };
    const link = {
      source: "a".repeat(64),
      target: "b".repeat(64),
      status: "unique",
      packet_count: 5,
      forward_count: 5,
      reverse_count: 0,
      snr_avg: null,
      last_seen: "2024-01-01T00:00:00Z",
    };
    const get = vi.spyOn(api, "apiGet").mockImplementation(async (path) =>
      path.includes("/topology/links")
        ? {
            days: 7,
            min_packets: 3,
            items: [link, { ...link, target: "c".repeat(64) }],
            hidden_count: 4,
          }
        : { ...MAP_DATA, nodes: [MAP_DATA.nodes[0], other] },
    );
    renderWithProviders(<MapPage />);
    await screen.findByTestId("mock-map");
    fireEvent.click(document.querySelector("#filter-toggle")!);
    expect(get.mock.calls.some(([p]) => p.includes("topology"))).toBe(false);

    fireEvent.click(screen.getByTestId("show-links"));
    expect(await screen.findAllByTestId("map-link")).toHaveLength(1);
    expect(screen.getByTestId("links-hidden")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("show-links"));
    expect(screen.queryByTestId("map-link")).toBeNull();
  });
});
