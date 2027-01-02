import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";

const navigate = vi.hoisted(() => vi.fn());
vi.mock("react-router", async (original) => ({
  ...(await original<typeof import("react-router")>()),
  useNavigate: () => navigate,
}));
vi.mock("@/components/charts/Charts", () => ({
  StatsTrendChart: ({
    trend,
    series,
    onPick,
  }: {
    trend: Trend;
    series: { label: string }[];
    onPick?: (point: TrendPoint) => void;
  }) => (
    <button
      data-testid={`chart-${series[0].label}`}
      onClick={() => onPick?.(trend.data[0])}
    />
  ),
  StackedBarChart: () => null,
  RoutesTrendChart: () => null,
}));

import { DashboardPage as Dashboard } from "@/pages/Dashboard";
import { makeConfig } from "@/test/makeConfig";
import { renderWithProviders } from "@/test/renderWithProviders";
import * as api from "@/utils/api";
import type { Trend, TrendPoint } from "@/utils/stats";

const PERIOD = {
  start: "2026-07-05",
  end: "2026-07-11",
  recorded_since: "2026-06-01",
  shortened: false,
};
const TREND: Trend = {
  ...PERIOD,
  step: "day",
  data: [{ start: "2026-07-05", end: "2026-07-05", count: 4, complete: true }],
  total: 150,
  previous_total: 100,
  available_from: "2026-07-01",
};

function respond(path: string): unknown {
  if (path.endsWith("/trends/messages")) return { ...TREND, total: 7 };
  if (path.includes("/trends/")) return TREND;
  if (path.endsWith("/breakdown/channel")) {
    return { ...PERIOD, data: [{ label: "17", count: 3 }, { label: "other", count: 1 }] };
  }
  if (path.includes("/breakdown/")) return { ...PERIOD, data: [] };
  if (path.endsWith("/busiest-hours")) {
    const averages = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
    averages[2][14] = 9.5;
    return { ...PERIOD, averages };
  }
  if (path.endsWith("/top-nodes")) {
    return {
      ...PERIOD,
      data: [
        { public_key: "a".repeat(64), count: 9, name: "Alpha", tag_name: null, exists: true },
        { public_key: "b".repeat(64), count: 5, name: null, tag_name: null, exists: false },
      ],
    };
  }
  if (path.endsWith("/records")) {
    const record = { total: 1234, busiest: null, since: "2026-06-01" };
    return { packets: record, messages: record, adverts: null, active_nodes: record };
  }
  if (path.endsWith("/routes-overview")) return { days: 7, routes: [] };
  if (path.endsWith("/recent-activity")) {
    return { recent_advertisements: [], channel_messages: {} };
  }
  if (path.endsWith("/channels")) return { items: [{ channel_hash: "11", name: "Public" }] };
  throw new Error(`Unexpected: ${path}`);
}

describe("Dashboard", () => {
  let apiGet: MockInstance<typeof api.apiGet>;

  beforeEach(() => {
    navigate.mockReset();
    apiGet = vi.spyOn(api, "apiGet");
    apiGet.mockImplementation(async (path) => respond(path));
  });

  /** Ranges asked for, by path. */
  const requested = () =>
    apiGet.mock.calls
      .filter(([, params]) => params && "range" in params)
      .map(([, params]) => (params as { range: string }).range);

  it("shows the page at once, with a placeholder in each card", () => {
    apiGet.mockReturnValue(new Promise(() => {}));
    renderWithProviders(<Dashboard />);
    expect(screen.getByRole("heading", { name: "entities.dashboard" })).toBeVisible();
    expect(screen.getAllByRole("status").length).toBeGreaterThan(5);
  });

  it("keeps the other cards when one fails", async () => {
    apiGet.mockImplementation(async (path) => {
      if (path.endsWith("/records")) throw new Error("records are broken");
      return respond(path);
    });
    renderWithProviders(<Dashboard />);
    expect(await screen.findByRole("alert")).toHaveTextContent("records are broken");
    expect(await screen.findByTestId("chart-entities.packets")).toBeInTheDocument();
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
  });

  it("asks every card for the range in the address", async () => {
    renderWithProviders(<Dashboard />, { route: "/dashboard?range=1y" });
    await screen.findByText("Alpha");
    expect(new Set(requested())).toEqual(new Set(["1y"]));
    expect(
      screen.getByRole("button", { name: "dashboard.range_short_1y" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("changes the range of every card", async () => {
    renderWithProviders(<Dashboard />);
    await screen.findByText("Alpha");
    const before = requested();
    expect(new Set(before)).toEqual(new Set(["7d"]));
    apiGet.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "dashboard.range_short_all" }));
    await waitFor(() => expect(requested()).toHaveLength(before.length));
    expect(new Set(requested())).toEqual(new Set(["all"]));
  });

  it("shows the change only when there is a full period to compare", async () => {
    apiGet.mockImplementation(async (path) =>
      path.endsWith("/trends/packets")
        ? TREND
        : path.includes("/trends/")
          ? { ...TREND, previous_total: null }
          : respond(path),
    );
    renderWithProviders(<Dashboard />);
    await screen.findByText("Alpha");
    expect(screen.getAllByTestId("change-badge").map((b) => b.textContent)).toEqual([
      "▲ 50%",
    ]);
  });

  it.each([
    ["packets", "/packets?since=2026-07-05&until=2026-07-05&observed_by=all"],
    [
      "messages",
      "/messages?since=2026-07-05&until=2026-07-05&include_spam=true&observed_by=all",
    ],
    ["advertisements", "/advertisements?since=2026-07-05&until=2026-07-05&observed_by=all"],
  ])("lists the %s behind a point", async (entity, url) => {
    renderWithProviders(<Dashboard />);
    fireEvent.click(await screen.findByTestId(`chart-entities.${entity}`));
    expect(navigate).toHaveBeenCalledWith(url);
  });

  it("names the busiest hour and the one pointed at", async () => {
    renderWithProviders(<Dashboard />);
    const summary = await screen.findByTestId("busiest-hour");
    expect(summary).toHaveTextContent("Wednesday 14:00");
    fireEvent.mouseEnter(screen.getByTitle(/^Monday 03:00/));
    expect(summary).toHaveTextContent("Monday 03:00");
  });

  it("links channels by name, but not the combined rest", async () => {
    renderWithProviders(<Dashboard />);
    expect(await screen.findByRole("link", { name: "Public" })).toHaveAttribute(
      "href",
      expect.stringContaining("channel_idx=17"),
    );
    expect(screen.getByText("dashboard.other").closest("a")).toBeNull();
  });

  it("links only nodes that still exist", async () => {
    renderWithProviders(<Dashboard />);
    expect(await screen.findByRole("link", { name: "Alpha" })).toBeInTheDocument();
    expect(screen.getByText("bbbbbbbbbbbb…").closest("a")).toBeNull();
  });

  it("leaves out records without history", async () => {
    renderWithProviders(<Dashboard />);
    const heading = screen.getByRole("heading", { name: "dashboard.records" });
    const card = within(heading.closest("section")!);
    expect(await card.findAllByRole("listitem")).toHaveLength(3);
  });

  it.each([
    [{}, "packets", 3],
    [{ packets: false }, "messages", 2],
    [{ packets: false, messages: false, advertisements: false }, "nodes", 0],
  ])("picks the lead chart for features %j", async (features, lead, others) => {
    renderWithProviders(<Dashboard />, { config: makeConfig({ features }) });
    expect(await screen.findByTestId("dashboard-lead")).toHaveAttribute(
      "data-lead",
      lead,
    );
    expect(screen.queryAllByTestId("dashboard-compact")).toHaveLength(others);
  });

  it("asks for nothing that belongs to a disabled feature", async () => {
    renderWithProviders(<Dashboard />, {
      config: makeConfig({ features: { nodes: false, messages: false, routes: false } }),
    });
    await screen.findByTestId("chart-entities.packets");
    const paths = apiGet.mock.calls.map(([path]) => path).join(" ");
    expect(paths).not.toMatch(/nodes|trends\/messages|breakdown\/channel|routes/);
    expect(
      screen.queryByRole("button", { name: "entities.messages" }),
    ).not.toBeInTheDocument();
  });
});
