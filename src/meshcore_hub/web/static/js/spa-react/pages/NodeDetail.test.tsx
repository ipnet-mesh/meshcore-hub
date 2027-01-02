import { screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { Route, Routes, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-leaflet", () => ({
  MapContainer: ({ children }: { children: ReactNode }) => (
    <div data-testid="mock-map">{children}</div>
  ),
  TileLayer: () => null,
  Marker: () => null,
  Popup: () => null,
  useMap: () => ({
    setView: () => {},
    getSize: () => ({ x: 0, y: 0 }),
    latLngToContainerPoint: () => ({ x: 0, y: 0 }),
    containerPointToLatLng: () => ({ lat: 0, lng: 0 }),
  }),
}));

vi.mock("leaflet", () => ({
  divIcon: () => ({}),
  latLngBounds: () => ({}),
  point: () => ({}),
}));

vi.mock("@/components/MeshQrCode", () => ({
  MeshQrCode: () => <div data-testid="mock-qr" />,
}));

import { NodeDetailPage as NodeDetail } from "@/pages/NodeDetail";
import { renderWithProviders } from "@/test/renderWithProviders";
import * as api from "@/utils/api";

const KEY = "a".repeat(64);
const NODE = {
  public_key: KEY,
  name: "DetailNode",
  adv_type: "chat",
  last_seen: "2024-01-01T00:00:00Z",
  tags: [],
};

function mockNodeDetailApi() {
  vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
    if (path.includes(`/api/v1/nodes/${KEY}`)) return NODE;
    if (path.includes("/api/v1/advertisements")) return { items: [], total: 0 };
    throw new Error(`Unexpected: ${path}`);
  });
}

describe("NodeDetail links", () => {
  it("leads to everything related to the node", async () => {
    vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
      if (path.includes("/api/v1/nodes/")) {
        return { ...NODE, lat: 1, lon: 2, is_observer: true };
      }
      if (path === "/api/v1/messages") {
        return {
          items: [
            { text: "hi", received_at: "2024-01-01T00:00:00Z", packet_hash: "H1" },
          ],
        };
      }
      if (path === "/api/v1/routes") {
        const route = { from_label: "A", enabled: true };
        return {
          items: [
            { ...route, id: "r1", to_label: "B", route_nodes: [{ public_key: KEY }] },
            { ...route, id: "r2", to_label: "C", route_nodes: [] },
          ],
        };
      }
      if (path.includes("/topology/")) return null;
      return { items: [], total: 0 };
    });
    renderWithProviders(<NodeDetail />, {
      route: `/nodes/${KEY}`,
      routePath: "/nodes/:publicKey",
    });
    await screen.findByText("A → B");
    await screen.findByText("hi");
    const hrefs = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(
      expect.arrayContaining([
        `/advertisements?route_type=all&public_key=${KEY}&observed_by=all`,
        `/messages?pubkey_prefix=${KEY}&observed_by=all`,
        `/packets?source=${KEY}&observed_by=all`,
        `/packets?observed_by=${KEY}`,
        `/map?node=${KEY}`,
        "/packets/hash/H1",
        "/routes/r1",
      ]),
    );
    expect(hrefs).not.toContain("/routes/r2");
  });
});

describe("NodeDetail", () => {
  it("shows a loading state before data resolves", () => {
    vi.spyOn(api, "apiGet").mockReturnValue(new Promise(() => {}));
    renderWithProviders(<NodeDetail />, {
      route: `/nodes/${KEY}`,
      routePath: "/nodes/:publicKey",
    });
    expect(document.querySelector(".loading-spinner")).not.toBeNull();
  });

  it("renders node detail after data resolves", async () => {
    mockNodeDetailApi();
    renderWithProviders(<NodeDetail />, {
      route: `/nodes/${KEY}`,
      routePath: "/nodes/:publicKey",
    });
    await waitFor(() => {
      expect(document.querySelector(".loading-spinner")).toBeNull();
    });
    expect(
      screen.getByRole("heading", { name: "DetailNode" }).querySelector("svg"),
    ).not.toBeNull();
  });

  it("shows an error on fetch failure", async () => {
    vi.spyOn(api, "apiGet").mockRejectedValue(new Error("node error"));
    renderWithProviders(<NodeDetail />, {
      route: `/nodes/${KEY}`,
      routePath: "/nodes/:publicKey",
    });
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("node error");
    });
  });

  it.each([
    { matches: 1, expected: `/nodes/${KEY}` },
    { matches: 2, expected: "/nodes?pubkey_prefix=aa" },
  ])("resolves a short address with $matches match(es)", async (scenario) => {
    vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
      if (path === "/api/v1/nodes")
        return { items: [{ public_key: KEY }], total: scenario.matches };
      if (path.includes(`/api/v1/nodes/${KEY}`)) return NODE;
      return { items: [], total: 0 };
    });
    function Location() {
      const { pathname, search } = useLocation();
      return <div data-testid="loc">{pathname + search}</div>;
    }
    renderWithProviders(
      <>
        <Routes>
          <Route path="/nodes/:publicKey" element={<NodeDetail />} />
          <Route path="/nodes" element={null} />
        </Routes>
        <Location />
      </>,
      { route: "/nodes/aa" },
    );
    await waitFor(() => {
      expect(screen.getByTestId("loc").textContent).toBe(scenario.expected);
    });
  });
});
