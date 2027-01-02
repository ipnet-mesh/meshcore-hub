import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/charts/Charts", () => ({
  ActivityChart: () => null,
  TrendLineChart: () => null,
  StackedBarChart: () => null,
  RoutesTrendChart: () => null,
  RouteDetailStrip: () => null,
}));

import { RoutesPage as Routes } from "@/pages/Routes";
import { renderWithProviders } from "@/test/renderWithProviders";
import { makeConfig } from "@/test/makeConfig";
import * as api from "@/utils/api";

const ROUTES = {
  items: [
    {
      id: "r1",
      from_label: "NodeA",
      to_label: "NodeB",
      description: "Primary route",
      visibility: "community",
      enabled: true,
      reversible: false,
      match_width: 60,
      window_hours: 6,
      quality_avg: "clear",
      route_result: { quality: "clear", state: "healthy" },
      route_nodes: [],
      route_observers: [],
      created_by: null,
      owner: null,
    },
  ],
};

const ROUTE_DETAIL = {
  id: "r1",
  from_label: "NodeA",
  to_label: "NodeB",
  recent_matches: [],
};

const ROUTE_HISTORY = {
  buckets: [],
};

function mockRoutesApi() {
  vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
    if (path === "/api/v1/routes") return ROUTES;
    if (path.match(/\/api\/v1\/routes\/[^/]+$/)) return ROUTE_DETAIL;
    if (path.includes("/history")) return ROUTE_HISTORY;
    throw new Error(`Unexpected: ${path}`);
  });
}

describe("Routes", () => {
  it("shows a loading state before data resolves", () => {
    vi.spyOn(api, "apiGet").mockReturnValue(new Promise(() => {}));
    renderWithProviders(<Routes />);
    expect(document.querySelector(".loading-spinner")).not.toBeNull();
  });

  it("renders route cards after data resolves", async () => {
    mockRoutesApi();
    renderWithProviders(<Routes />);
    await waitFor(() => {
      expect(screen.getAllByText("NodeA").length).toBeGreaterThanOrEqual(1);
    });
    expect(
      screen.getByRole("heading", { name: "entities.routes" }).querySelector("svg"),
    ).not.toBeNull();
  });

  it("renders matched/threshold/degraded stat with dash separator", async () => {
    const data = {
      items: [
        {
          ...ROUTES.items[0],
          route_result: {
            quality: "clear",
            state: "healthy",
            matched_count: 3,
            threshold: 5,
            effective_clear: 2,
          },
        },
      ],
    };
    vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
      if (path === "/api/v1/routes") return data;
      if (path.match(/\/api\/v1\/routes\/[^/]+$/)) return ROUTE_DETAIL;
      if (path.includes("/history")) return ROUTE_HISTORY;
      throw new Error(`Unexpected: ${path}`);
    });
    renderWithProviders(<Routes />);
    await waitFor(() => {
      expect(screen.getByText("3/5-2")).toBeInTheDocument();
    });
  });

  it("shows Now label for the last history chart entry", async () => {
    const historyWithData = {
      data: [
        { date: "2026-07-20", matched: 0, total: 0 },
        { date: "2026-07-21", matched: 1, total: 1 },
      ],
    };
    vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
      if (path === "/api/v1/routes") return ROUTES;
      if (path.match(/\/api\/v1\/routes\/[^/]+$/)) return ROUTE_DETAIL;
      if (path.includes("/history")) return historyWithData;
      throw new Error(`Unexpected: ${path}`);
    });
    renderWithProviders(<Routes />);
    await waitFor(() => {
      expect(screen.getByText("common.now")).toBeInTheDocument();
    });
  });

  it("places the history strip above the variable-height card content", async () => {
    const data = {
      items: [
        {
          ...ROUTES.items[0],
          route_nodes: [{ node_id: "n1", public_key: "ab".repeat(32), name: "Hop1" }],
        },
      ],
    };
    vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
      if (path === "/api/v1/routes") return data;
      if (path.match(/\/api\/v1\/routes\/[^/]+$/)) return ROUTE_DETAIL;
      if (path.includes("/history")) return ROUTE_HISTORY;
      throw new Error(`Unexpected: ${path}`);
    });
    renderWithProviders(<Routes />);
    const strip = await screen.findByTestId("route-history");
    for (const el of [screen.getByText("Primary route"), screen.getByText(/^Hop1/)]) {
      expect(
        strip.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it("reserves the history strip while detail and history are loading", async () => {
    vi.spyOn(api, "apiGet").mockImplementation((path) =>
      path === "/api/v1/routes" ? Promise.resolve(ROUTES) : new Promise(() => {}),
    );
    renderWithProviders(<Routes />);
    expect(await screen.findByTestId("route-history")).toBeInTheDocument();
  });

  it("shows an error on fetch failure", async () => {
    vi.spyOn(api, "apiGet").mockRejectedValue(new Error("routes error"));
    renderWithProviders(<Routes />);
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("routes error");
    });
  });
});

describe("Routes role-gated management", () => {
  // hasRole() reads window.__APP_CONFIG__ directly (not the React context),
  // so we must assign the global to simulate an authenticated session.
  function setRoles(roles: string[]) {
    window.__APP_CONFIG__ = makeConfig({
      oidc_enabled: true,
      roles,
      role_names: { admin: "admin", operator: "operator", member: "member" },
    });
  }

  afterEach(() => {
    window.__APP_CONFIG__ = makeConfig();
  });

  it("hides the add button from an unprivileged user", async () => {
    setRoles(["member"]);
    mockRoutesApi();
    renderWithProviders(<Routes />);
    await waitFor(() => {
      expect(screen.getAllByText("NodeA").length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.queryByTestId("add-route")).toBeNull();
  });

  it("shows the add button to an operator", async () => {
    setRoles(["operator"]);
    mockRoutesApi();
    renderWithProviders(<Routes />);
    expect(await screen.findByTestId("add-route")).toBeInTheDocument();
  });

  it("offers all visibility tiers to an admin", async () => {
    setRoles(["admin"]);
    mockRoutesApi();
    renderWithProviders(<Routes />);
    fireEvent.click(await screen.findByTestId("add-route"));
    const select = (await screen.findByTestId(
      "route-visibility",
    )) as HTMLSelectElement;
    const values = Array.from(select.options).map((o) => o.value);
    expect(values).toEqual(["community", "member", "operator", "admin"]);
  });

  it("hides the admin tier from an operator", async () => {
    setRoles(["operator"]);
    mockRoutesApi();
    renderWithProviders(<Routes />);
    fireEvent.click(await screen.findByTestId("add-route"));
    const select = (await screen.findByTestId(
      "route-visibility",
    )) as HTMLSelectElement;
    const values = Array.from(select.options).map((o) => o.value);
    expect(values).toEqual(["community", "member", "operator"]);
    expect(values).not.toContain("admin");
  });
});

describe("Routes per-route ownership gating", () => {
  function buildConfig(roles: string[], userSub: string) {
    return makeConfig({
      oidc_enabled: true,
      roles,
      role_names: { admin: "admin", operator: "operator", member: "member" },
      user: { sub: userSub, name: "Test User" },
    });
  }

  afterEach(() => {
    window.__APP_CONFIG__ = makeConfig();
  });

  it("hides edit/delete on routes the operator does not own", async () => {
    const cfg = buildConfig(["operator"], "op-1");
    window.__APP_CONFIG__ = cfg;
    const data = {
      items: [
        {
          ...ROUTES.items[0],
          id: "other",
          from_label: "OtherRoute",
          created_by: "different-op",
          owner: null,
        },
      ],
    };
    vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
      if (path === "/api/v1/routes") return data;
      if (path.match(/\/api\/v1\/routes\/[^/]+$/)) return ROUTE_DETAIL;
      if (path.includes("/history")) return ROUTE_HISTORY;
      throw new Error(`Unexpected: ${path}`);
    });

    renderWithProviders(<Routes />, { config: cfg });
    await waitFor(() => {
      expect(screen.getByText("OtherRoute")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("edit-route")).toBeNull();
    expect(screen.queryByTestId("delete-route")).toBeNull();
  });

  it("shows edit/delete on routes the operator owns", async () => {
    const cfg = buildConfig(["operator"], "op-1");
    window.__APP_CONFIG__ = cfg;
    const data = {
      items: [
        {
          ...ROUTES.items[0],
          id: "mine",
          from_label: "MyRoute",
          created_by: "op-1",
          owner: { user_id: "op-1", name: "Test Operator", profile_id: "p1" },
        },
      ],
    };
    vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
      if (path === "/api/v1/routes") return data;
      if (path.match(/\/api\/v1\/routes\/[^/]+$/)) return ROUTE_DETAIL;
      if (path.includes("/history")) return ROUTE_HISTORY;
      throw new Error(`Unexpected: ${path}`);
    });

    renderWithProviders(<Routes />, { config: cfg });
    await waitFor(() => {
      expect(screen.queryByTestId("edit-route")).not.toBeNull();
    });
    expect(screen.getByTestId("edit-route")).toBeInTheDocument();
    expect(screen.getByTestId("delete-route")).toBeInTheDocument();
  });

  it("shows edit/delete on all routes for an admin", async () => {
    const cfg = buildConfig(["admin"], "adm-1");
    window.__APP_CONFIG__ = cfg;
    const data = {
      items: [
        {
          ...ROUTES.items[0],
          id: "legacy",
          from_label: "LegacyRoute",
          created_by: null,
          owner: null,
        },
        {
          ...ROUTES.items[0],
          id: "other",
          from_label: "OtherRoute",
          created_by: "op-99",
          owner: { user_id: "op-99", name: "Someone", profile_id: "p2" },
        },
      ],
    };
    vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
      if (path === "/api/v1/routes") return data;
      if (path.match(/\/api\/v1\/routes\/[^/]+$/)) return ROUTE_DETAIL;
      if (path.includes("/history")) return ROUTE_HISTORY;
      throw new Error(`Unexpected: ${path}`);
    });

    renderWithProviders(<Routes />, { config: cfg });
    await waitFor(() => {
      expect(screen.getByText("LegacyRoute")).toBeInTheDocument();
    });
    const editButtons = screen.getAllByTestId("edit-route");
    const deleteButtons = screen.getAllByTestId("delete-route");
    expect(editButtons).toHaveLength(2);
    expect(deleteButtons).toHaveLength(2);
  });

  it("displays the owner name badge when set", async () => {
    const cfg = buildConfig(["operator"], "op-1");
    window.__APP_CONFIG__ = cfg;
    const data = {
      items: [
        {
          ...ROUTES.items[0],
          id: "named",
          from_label: "NamedRoute",
          created_by: "op-1",
          owner: { user_id: "op-1", name: "Alice", profile_id: "p1" },
        },
      ],
    };
    vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
      if (path === "/api/v1/routes") return data;
      if (path.match(/\/api\/v1\/routes\/[^/]+$/)) return ROUTE_DETAIL;
      if (path.includes("/history")) return ROUTE_HISTORY;
      throw new Error(`Unexpected: ${path}`);
    });

    renderWithProviders(<Routes />, { config: cfg });
    await waitFor(() => {
      expect(screen.getByText("Alice")).toBeInTheDocument();
    });
  });

  it("hides the owner badge when no owner is set", async () => {
    const cfg = buildConfig(["operator"], "op-1");
    window.__APP_CONFIG__ = cfg;
    const data = {
      items: [
        {
          ...ROUTES.items[0],
          id: "legacy",
          from_label: "LegacyRoute",
          created_by: null,
          owner: null,
        },
      ],
    };
    vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
      if (path === "/api/v1/routes") return data;
      if (path.match(/\/api\/v1\/routes\/[^/]+$/)) return ROUTE_DETAIL;
      if (path.includes("/history")) return ROUTE_HISTORY;
      throw new Error(`Unexpected: ${path}`);
    });

    renderWithProviders(<Routes />, { config: cfg });
    await waitFor(() => {
      expect(screen.getByText("LegacyRoute")).toBeInTheDocument();
    });
    // No owner link should be present (only the route card title contains "LegacyRoute")
    const links = screen.queryAllByRole("link");
    expect(links.filter((l) => l.textContent === "Test User")).toHaveLength(0);
  });
});

describe("Routes mine filter", () => {
  function buildConfig(roles: string[], userSub: string) {
    return makeConfig({
      oidc_enabled: true,
      roles,
      role_names: { admin: "admin", operator: "operator", member: "member" },
      user: { sub: userSub, name: "Test User" },
    });
  }

  afterEach(() => {
    window.__APP_CONFIG__ = makeConfig();
  });

  it("passes mine=true to apiGet when URL has ?mine=true", async () => {
    const cfg = buildConfig(["operator"], "op-1");
    window.__APP_CONFIG__ = cfg;
    const spy = vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
      if (path === "/api/v1/routes") return ROUTES;
      if (path.match(/\/api\/v1\/routes\/[^/]+$/)) return ROUTE_DETAIL;
      if (path.includes("/history")) return ROUTE_HISTORY;
      throw new Error(`Unexpected: ${path}`);
    });

    renderWithProviders(<Routes />, {
      config: cfg,
      route: "/routes?mine=true",
    });
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith(
        "/api/v1/routes",
        expect.objectContaining({ mine: "true" }),
        expect.anything(),
      );
    });
  });

  it("omits mine param when URL has no ?mine=true", async () => {
    const cfg = buildConfig(["operator"], "op-1");
    window.__APP_CONFIG__ = cfg;
    const spy = vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
      if (path === "/api/v1/routes") return ROUTES;
      if (path.match(/\/api\/v1\/routes\/[^/]+$/)) return ROUTE_DETAIL;
      if (path.includes("/history")) return ROUTE_HISTORY;
      throw new Error(`Unexpected: ${path}`);
    });

    renderWithProviders(<Routes />, { config: cfg, route: "/routes" });
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith(
        "/api/v1/routes",
        {},
        expect.anything(),
      );
    });
  });

  it("hides filter toggle for members", async () => {
    const cfg = buildConfig(["member"], "mem-1");
    window.__APP_CONFIG__ = cfg;
    mockRoutesApi();
    renderWithProviders(<Routes />, { config: cfg });
    await waitFor(() => {
      expect(screen.getAllByText("NodeA").length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.queryByTestId("routes-mine-toggle")).toBeNull();
    expect(screen.queryByLabelText(/filters/i)).toBeNull();
  });

  it("hides filter toggle when OIDC is disabled", async () => {
    window.__APP_CONFIG__ = makeConfig();
    mockRoutesApi();
    renderWithProviders(<Routes />);
    await waitFor(() => {
      expect(screen.getAllByText("NodeA").length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.queryByTestId("routes-mine-toggle")).toBeNull();
  });

  it("shows the mine toggle for operators when filter panel is open", async () => {
    const cfg = buildConfig(["operator"], "op-1");
    window.__APP_CONFIG__ = cfg;
    mockRoutesApi();
    renderWithProviders(<Routes />, { config: cfg });
    await screen.findByTestId("add-route");
    fireEvent.click(screen.getByLabelText(/filters/i));
    expect(await screen.findByTestId("routes-mine-toggle")).toBeInTheDocument();
  });

  it("checkbox is checked on load when URL has ?mine=true", async () => {
    const cfg = buildConfig(["operator"], "op-1");
    window.__APP_CONFIG__ = cfg;
    mockRoutesApi();
    renderWithProviders(<Routes />, {
      config: cfg,
      route: "/routes?mine=true",
    });
    // The panel opens by itself to show the active filter.
    const toggle = (await screen.findByTestId(
      "routes-mine-toggle",
    )) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
  });
});

describe("Routes search", () => {
  it("narrows the list by text and health, and can be undone", async () => {
    const route = (id: string, from: string, quality: string, enabled = true) => ({
      ...ROUTES.items[0],
      id,
      from_label: from,
      quality_avg: quality,
      enabled,
    });
    vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
      if (path === "/api/v1/routes") {
        return {
          items: [
            route("r1", "North", "clear"),
            route("r2", "South", "failing"),
            route("r3", "West", "failing", false),
          ],
        };
      }
      return path.includes("/history") ? ROUTE_HISTORY : ROUTE_DETAIL;
    });
    renderWithProviders(<Routes />, { route: "/routes?health=failing" });
    const shown = () =>
      screen
        .queryAllByTestId("route-card")
        .map((card) => card.getAttribute("data-route-label")?.split(" ")[0]);
    await waitFor(() => expect(shown()).toEqual(["South"]));

    fireEvent.change(screen.getByTestId("instant-search"), {
      target: { value: "north" },
    });
    expect(shown()).toEqual([]);
    fireEvent.click(screen.getByTestId("clear-filters"));
    expect(shown()).toEqual(["North", "South", "West"]);
  });
});
