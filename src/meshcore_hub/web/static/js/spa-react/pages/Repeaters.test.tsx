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

  it("refetches when the period changes", async () => {
    const get = vi.spyOn(api, "apiGet").mockResolvedValue(LIST);
    renderWithProviders(<Repeaters />);
    fireEvent.click(screen.getByTestId("period-30"));
    await waitFor(() => {
      expect(get).toHaveBeenLastCalledWith(
        "/api/v1/topology/repeaters",
        { days: 30, include_unknown: false },
        expect.anything(),
      );
    });
  });

  it("hides unknown repeaters until asked, keeping the period", async () => {
    const get = vi.spyOn(api, "apiGet").mockResolvedValue(LIST);
    renderWithProviders(<Repeaters />, { route: "/repeaters?days=30" });
    const toggle = await screen.findByTestId("show-unknown");
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(get).toHaveBeenLastCalledWith(
        "/api/v1/topology/repeaters",
        { days: 30, include_unknown: true },
        expect.anything(),
      );
    });
  });

  it("shows empty and error states", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue({ ...LIST, items: [] });
    const { unmount } = renderWithProviders(<Repeaters />);
    expect(await screen.findByText("topology.no_data")).toBeInTheDocument();
    unmount();
    vi.spyOn(api, "apiGet").mockRejectedValue(new Error("boom"));
    renderWithProviders(<Repeaters />);
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
  });
});
