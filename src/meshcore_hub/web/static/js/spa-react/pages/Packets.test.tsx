import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Packets } from "@/pages/Packets";
import { renderWithProviders } from "@/test/renderWithProviders";
import * as api from "@/utils/api";

const GROUPS = {
  items: [
    {
      packet_hash: "hash1",
      event_type: "advert",
      channel_idx: 17,
      path_hash_bytes: null,
      reception_count: 3,
      observer_count: 2,
      first_seen: "2024-01-01T00:00:00Z",
      redacted: false,
      receptions: [{ packet_id: "p1" }],
    },
  ],
  total: 1,
};

function mockPacketsApi() {
  vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
    if (path.includes("/api/v1/packet-groups")) return GROUPS;
    if (path.includes("/api/v1/channels")) return { items: [] };
    throw new Error(`Unexpected: ${path}`);
  });
}

describe("Packets", () => {
  it("shows a loading spinner before data resolves", () => {
    vi.spyOn(api, "apiGet").mockReturnValue(new Promise(() => {}));
    renderWithProviders(<Packets />);
    expect(document.querySelector(".loading-spinner")).not.toBeNull();
  });

  it("renders packet group rows after data resolves", async () => {
    mockPacketsApi();
    renderWithProviders(<Packets />);
    await waitFor(() => {
      expect(screen.getByText("hash1")).toBeInTheDocument();
    });
    expect(
      screen.getByRole("heading", { name: "entities.packets" }).querySelector("svg"),
    ).not.toBeNull();
  });

  it("shows an error alert on fetch failure", async () => {
    vi.spyOn(api, "apiGet").mockRejectedValue(new Error("network error"));
    const { container } = renderWithProviders(<Packets />);
    await waitFor(() => {
      expect(container.querySelector('[data-tip="network error"]')).not.toBeNull();
    });
  });

  it("renders an empty state when no packets exist", async () => {
    vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
      if (path.includes("/api/v1/packet-groups")) return { items: [], total: 0 };
      if (path.includes("/api/v1/channels")) return { items: [] };
      throw new Error(`Unexpected: ${path}`);
    });
    renderWithProviders(<Packets />);
    await waitFor(() => {
      expect(screen.queryByText("hash1")).not.toBeInTheDocument();
    });
  });

  it("links each packet so it can be opened by keyboard", async () => {
    mockPacketsApi();
    renderWithProviders(<Packets />);
    expect(await screen.findByRole("link", { name: "hash1" })).toHaveAttribute(
      "href",
      "/packets/hash/hash1",
    );
  });

  it("passes the path node filter to the API", async () => {
    mockPacketsApi();
    renderWithProviders(<Packets />, { route: "/packets?path_node=A1FA" });
    await screen.findByText("hash1");
    expect(api.apiGet).toHaveBeenCalledWith(
      "/api/v1/packet-groups",
      expect.objectContaining({ path_node: "A1FA" }),
      expect.anything(),
    );
    expect(screen.getByDisplayValue("A1FA")).toBeInTheDocument();
  });
});

describe("Packets filters", () => {
  const requested = () => {
    const calls = vi
      .mocked(api.apiGet)
      .mock.calls.filter(([path]) => path.includes("packet-groups"));
    return calls[calls.length - 1]?.[1];
  };

  it("passes source, route type and dates to the API", async () => {
    mockPacketsApi();
    renderWithProviders(<Packets />, {
      route:
        "/packets?source=aabbccdd&route_type=direct,transport_direct&since=2026-01-02&until=2026-01-03",
    });
    await screen.findByText("hash1");
    expect(requested()).toMatchObject({
      source: "aabbccdd",
      route_type: "direct,transport_direct",
      since: "2026-01-02T00:00:00.000Z",
      until: "2026-01-03T23:59:59.999Z",
    });
    expect(screen.getByTestId("active-filter-period")).toHaveTextContent(
      "2026-01-02 – 2026-01-03",
    );
  });

  it("looks further back than a week when only an end day is set", async () => {
    mockPacketsApi();
    renderWithProviders(<Packets />, { route: "/packets?until=2026-01-03" });
    await screen.findByText("hash1");
    expect(requested()).toMatchObject({ since: "1970-01-01T00:00:00.000Z" });
  });

  it("keeps the other filters when a period is picked", async () => {
    mockPacketsApi();
    renderWithProviders(<Packets />, {
      route: "/packets?source=aabbccdd&since=2026-01-02",
    });
    await screen.findByText("hash1");
    fireEvent.change(screen.getByDisplayValue("common.custom_dates"), {
      target: { value: "24h" },
    });
    await waitFor(() => expect(requested()).not.toHaveProperty("until"));
    expect(requested()).toMatchObject({ source: "aabbccdd" });
    expect(requested()?.since).not.toMatch(/^2026-01-02/);
    expect(screen.queryByLabelText("common.date_since")).toBeNull();
  });
});
