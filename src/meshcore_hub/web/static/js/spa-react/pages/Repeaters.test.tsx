import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Repeaters } from "@/pages/Repeaters";
import { renderWithProviders } from "@/test/renderWithProviders";
import * as api from "@/utils/api";

const node = (letter: string, name: string) => ({
  public_key: letter.repeat(64),
  name,
  adv_type: "repeater",
});
const stats = {
  packet_count: 12,
  share: 0.5,
  daily_average: 2,
  last_seen: "2026-01-01T00:00:00Z",
};
const LIST = {
  days: 7,
  total_packets: 24,
  total: 2,
  unknown_count: 9,
  items: [
    { ...stats, node: node("a", "Alpha"), hashes: ["AA"], status: "unique", candidates: [] },
    {
      ...stats,
      node: null,
      hashes: ["CC"],
      status: "ambiguous",
      candidates: [node("c", "Near"), node("d", "Far")],
    },
  ],
};

describe("Repeaters", () => {
  it("names exact matches and lists candidates for ambiguous ones", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue(LIST);
    renderWithProviders(<Repeaters />);
    expect(await screen.findByRole("link", { name: "Alpha" })).toHaveAttribute(
      "href",
      `/nodes/${"a".repeat(64)}`,
    );
    expect(screen.getByText("topology.status.ambiguous")).toBeInTheDocument();
    expect(screen.getByText("Near")).toBeInTheDocument();
    expect(screen.getByText("Far")).toBeInTheDocument();
  });

  it("applies the period and unknown filters through the shared form", async () => {
    const get = vi.spyOn(api, "apiGet").mockResolvedValue(LIST);
    renderWithProviders(<Repeaters />);
    await screen.findByText("Alpha");
    expect(screen.queryByTestId("show-unknown")).toBeNull();
    fireEvent.click(document.querySelector("#filter-toggle")!);

    fireEvent.change(document.querySelector('select[name="days"]')!, {
      target: { value: "30" },
    });
    await waitFor(() => {
      expect(get).toHaveBeenLastCalledWith(
        "/api/v1/topology/repeaters",
        { days: 30, include_unknown: false, limit: 20, offset: 0 },
        expect.anything(),
      );
    });

    fireEvent.click(screen.getByTestId("show-unknown"));
    await waitFor(() => {
      expect(get).toHaveBeenLastCalledWith(
        "/api/v1/topology/repeaters",
        { days: 30, include_unknown: true, limit: 20, offset: 0 },
        expect.anything(),
      );
    });
  });

  it("paginates, continuing the ranking and keeping filters", async () => {
    const get = vi
      .spyOn(api, "apiGet")
      .mockResolvedValue({ ...LIST, total: 45 });
    renderWithProviders(<Repeaters />, { route: "/repeaters?days=30&page=2" });
    await screen.findByText("Alpha");
    expect(get).toHaveBeenCalledWith(
      "/api/v1/topology/repeaters",
      { days: 30, include_unknown: false, limit: 20, offset: 20 },
      expect.anything(),
    );
    expect(screen.getAllByTestId("list-row")[0]).toHaveTextContent(/^21/);
    expect(screen.getByTestId("pagination-next")).toHaveAttribute(
      "href",
      "/repeaters?page=3&days=30&limit=20",
    );
  });

  it("shows empty and error states", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue({ ...LIST, items: [], total: 0 });
    const { unmount } = renderWithProviders(<Repeaters />);
    expect(await screen.findByText("topology.no_data")).toBeInTheDocument();
    unmount();
    vi.spyOn(api, "apiGet").mockRejectedValue(new Error("boom"));
    const { container } = renderWithProviders(<Repeaters />);
    await waitFor(() => {
      expect(container.querySelector('[data-tip="boom"]')).not.toBeNull();
    });
  });
});
