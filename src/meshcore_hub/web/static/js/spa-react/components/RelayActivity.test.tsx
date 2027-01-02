import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/charts/Charts", () => ({
  HourlyBarChart: () => <div data-testid="hourly" />,
  TrendLineChart: () => <div data-testid="daily" />,
}));

import { RelayActivity } from "@/components/RelayActivity";
import { renderWithProviders } from "@/test/renderWithProviders";
import * as api from "@/utils/api";

const KEY = "a".repeat(64);
const EMPTY = {
  public_key: KEY,
  days: 7,
  hashes: [],
  shared_hashes: [],
  packet_count: 0,
  inferred_count: 0,
  first_hop_share: 0,
  last_hop_share: 0,
  last_seen: null,
  daily: [],
  hourly: Array(24).fill(0),
  hourly_days: 2,
  neighbours: [],
};

describe("RelayActivity", () => {
  it("renders nothing for a node that never relayed", async () => {
    const get = vi.spyOn(api, "apiGet").mockResolvedValue(EMPTY);
    renderWithProviders(<RelayActivity publicKey={KEY} />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(screen.queryByTestId("relay-activity")).toBeNull();
  });

  it("shows charts, neighbours and a packets link", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue({
      ...EMPTY,
      hashes: ["AA"],
      packet_count: 5,
      neighbours: [
        {
          node: { public_key: "b".repeat(64), name: "Bravo", adv_type: "repeater" },
          status: "inferred",
          received_count: 3,
          sent_count: 2,
          snr_avg: null,
          last_seen: "2026-01-01T00:00:00Z",
        },
      ],
    });
    renderWithProviders(<RelayActivity publicKey={KEY} />);
    expect(await screen.findByText("Bravo")).toBeInTheDocument();
    expect(screen.getByTestId("daily")).toBeInTheDocument();
    expect(screen.getByTestId("hourly")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "common.view_entity" }),
    ).toHaveAttribute("href", "/packets?path_node=AA&observed_by=all");
  });

  it("hides exact-only figures when every packet was inferred", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue({
      ...EMPTY,
      shared_hashes: ["AA"],
      packet_count: 5,
      inferred_count: 5,
    });
    renderWithProviders(<RelayActivity publicKey={KEY} />);
    expect(await screen.findByTestId("daily")).toBeInTheDocument();
    expect(screen.queryByTestId("hourly")).toBeNull();
    expect(screen.queryByText(/topology.hop_shares/)).toBeNull();
  });

  it("explains shared hashes instead of showing counts", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue({ ...EMPTY, shared_hashes: ["AA"] });
    renderWithProviders(<RelayActivity publicKey={KEY} />);
    expect(await screen.findByText("topology.shared_hashes")).toBeInTheDocument();
    expect(screen.queryByTestId("daily")).toBeNull();
  });
});
