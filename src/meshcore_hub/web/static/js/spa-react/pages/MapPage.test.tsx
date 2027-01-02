import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useEffect, type ReactNode } from "react";
import { useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

const { map, marker, clusters } = vi.hoisted(() => ({
  map: { fitBounds: vi.fn(), setView: vi.fn() },
  marker: { openPopup: vi.fn() },
  clusters: {
    hasLayer: () => true,
    zoomToShowLayer: (_marker: unknown, done: () => void) => done(),
  },
}));

vi.mock("react-leaflet", () => ({
  MapContainer: ({ children }: { children: ReactNode }) => (
    <div data-testid="mock-map">{children}</div>
  ),
  TileLayer: () => null,
  Marker: ({ ref }: { ref?: (marker: unknown) => void }) => {
    useEffect(() => {
      ref?.(marker);
      return () => ref?.(null);
    });
    return <div data-testid="map-marker" />;
  },
  Popup: () => null,
  Polyline: () => <div data-testid="map-link" />,
  useMap: () => map,
}));

vi.mock("@/components/MarkerClusterGroup", () => ({
  MarkerClusterGroup: ({
    children,
    ref,
  }: {
    children: ReactNode;
    ref?: { current: unknown };
  }) => {
    if (ref) ref.current = clusters;
    return <div data-testid="cluster-group">{children}</div>;
  },
}));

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

  it("centres on a linked node and opens its popup", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue(MAP_DATA);
    map.fitBounds.mockClear();
    renderWithProviders(<MapPage />, {
      route: `/map?node=${"a".repeat(64)}`,
    });
    await waitFor(() => expect(marker.openPopup).toHaveBeenCalled());
    expect(map.setView.mock.calls[0][0]).toEqual([40.7, -74.0]);
    expect(map.fitBounds).not.toHaveBeenCalled();
  });

  it("says when a linked node is not on the map", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue(MAP_DATA);
    renderWithProviders(<MapPage />, { route: "/map?node=ffff" });
    expect(await screen.findByText("map.node_not_on_map")).toBeInTheDocument();
  });

  it("keeps its filters in the address", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue(MAP_DATA);
    const Address = () => <output>{useLocation().search}</output>;
    renderWithProviders(
      <>
        <MapPage />
        <Address />
      </>,
      { route: "/map?type=chat&labels=true" },
    );
    await screen.findByTestId("mock-map");
    const [, type] = screen.getAllByRole("combobox");
    expect(type).toHaveValue("chat");
    fireEvent.change(type, { target: { value: "repeater" } });
    expect(screen.getByRole("status")).toHaveTextContent(
      "?type=repeater&labels=true",
    );
    expect(screen.queryByTestId("map-marker")).toBeNull();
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
