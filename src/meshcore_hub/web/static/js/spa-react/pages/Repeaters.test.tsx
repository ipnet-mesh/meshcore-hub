import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Repeaters } from "@/pages/Repeaters";
import { renderWithProviders } from "@/test/renderWithProviders";
import * as api from "@/utils/api";

const node = (letter: string, name: string) => ({
  public_key: letter.repeat(64),
  name,
  adv_type: "repeater",
});
const stats = {
  rank: 21,
  packet_count: 12,
  inferred_count: 0,
  share: 0.5,
  daily_average: 2,
  last_seen: "2026-01-01T00:00:00Z",
};
const DEFAULTS = { search: "", sort: "packets", order: "desc" };
const LIST = {
  days: 7,
  total_packets: 24,
  unmatched_packets: 7,
  total: 2,
  ambiguous_count: 4,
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

const OBSERVERS = ["1", "2", "3"].map((letter) => ({
  public_key: letter.repeat(64),
  name: `Observer ${letter}`,
  tags: [],
}));

describe("Repeaters", () => {
  beforeEach(() => localStorage.clear());

  it("filters by observer and returns to the first page", async () => {
    const get = vi
      .spyOn(api, "apiGet")
      .mockImplementation(async (path: string) =>
        path === "/api/v1/nodes" ? { items: OBSERVERS } : { ...LIST, total: 45 },
      );
    const params = {
      days: 30,
      include_ambiguous: false,
      include_unknown: false,
      limit: 20,
      ...DEFAULTS,
    };
    renderWithProviders(<Repeaters />, { route: "/repeaters?days=30&page=2" });
    await screen.findByText("Alpha");
    expect(get).toHaveBeenLastCalledWith(
      "/api/v1/topology/repeaters",
      { ...params, offset: 20 },
      expect.anything(),
    );

    fireEvent.click(
      screen.getByRole("button", { name: /common.filter_observer_label/ }),
    );
    fireEvent.click(screen.getByLabelText("Observer 2"));
    // Returning to page one must not close the list between picks.
    fireEvent.click(screen.getByLabelText("Observer 3"));
    await waitFor(() => {
      expect(get).toHaveBeenLastCalledWith(
        "/api/v1/topology/repeaters",
        {
          ...params,
          offset: 0,
          observed_by: ["2".repeat(64), "3".repeat(64)],
        },
        expect.anything(),
      );
    });
  });

  it("names exact matches and lists candidates for ambiguous ones", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue(LIST);
    renderWithProviders(<Repeaters />);
    expect(await screen.findByRole("link", { name: "Alpha" })).toHaveAttribute(
      "href",
      `/nodes/${"a".repeat(64)}`,
    );
    expect(screen.getAllByText("topology.status.ambiguous")).not.toHaveLength(0);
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
        { ...DEFAULTS, days: 30, include_ambiguous: false, include_unknown: false, limit: 20, offset: 0 },
        expect.anything(),
      );
    });

    fireEvent.click(screen.getByTestId("show-unknown"));
    await waitFor(() => {
      expect(get).toHaveBeenLastCalledWith(
        "/api/v1/topology/repeaters",
        { ...DEFAULTS, days: 30, include_ambiguous: false, include_unknown: true, limit: 20, offset: 0 },
        expect.anything(),
      );
    });
  });

  it("shows how much was inferred and links only exact hashes", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue({
      ...LIST,
      items: [
        LIST.items[0],
        {
          ...stats,
          node: node("b", "Bravo"),
          hashes: [],
          status: "inferred",
          inferred_count: 9,
          candidates: [],
        },
      ],
    });
    renderWithProviders(<Repeaters />);
    await screen.findByText("Bravo");
    const [alpha, bravo] = screen.getAllByTestId("list-row");
    expect(alpha.querySelector('a[href="/packets?path_node=AA&observed_by=all"]')).not.toBeNull();
    expect(bravo.querySelector('a[href^="/packets"]')).toBeNull();
    expect(bravo).toHaveTextContent("BBBBBB");
    expect(bravo).toHaveTextContent("topology.status.inferred 75%");
    expect(screen.getByText(/topology.unmatched_total/)).toBeInTheDocument();
  });

  it("can list ambiguous hashes", async () => {
    const get = vi.spyOn(api, "apiGet").mockResolvedValue(LIST);
    renderWithProviders(<Repeaters />, {
      route: "/repeaters?include_unknown=true",
    });
    await screen.findByText("Alpha");
    fireEvent.click(screen.getByTestId("show-ambiguous"));
    await waitFor(() => {
      expect(get).toHaveBeenLastCalledWith(
        "/api/v1/topology/repeaters",
        { ...DEFAULTS, days: 7, include_ambiguous: true, include_unknown: true, limit: 20, offset: 0 },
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
      { ...DEFAULTS, days: 30, include_ambiguous: false, include_unknown: false, limit: 20, offset: 20 },
      expect.anything(),
    );
    expect(screen.getAllByTestId("list-row")[0]).toHaveTextContent(/^21/);
    expect(screen.getByTestId("pagination-next")).toHaveAttribute(
      "href",
      "/repeaters?page=3&days=30&limit=20&sort=packets&order=desc",
    );
  });

  it("sorts by column, with the most packets first", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue(LIST);
    renderWithProviders(<Repeaters />, {
      route: "/repeaters?sort=name&order=asc&search=al&page=2",
    });
    expect(await screen.findByTestId("sort-header-packets")).toHaveAttribute(
      "href",
      "/repeaters?search=al&days=7&limit=20&sort=packets&order=desc",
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
