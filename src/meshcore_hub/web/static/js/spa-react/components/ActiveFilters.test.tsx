import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ActiveFilters } from "@/components/ActiveFilters";
import { NoMatches } from "@/components/NoMatches";
import { renderWithProviders } from "@/test/renderWithProviders";

describe("ActiveFilters", () => {
  it("removes one filter and returns to the first page", () => {
    renderWithProviders(
      <ActiveFilters
        basePath="/packets"
        filters={[
          { param: "source", label: "Source", value: "aa" },
          { param: "other", label: "Other", value: "" },
          { param: ["period", "since", "until"], label: "Date", value: "x" },
        ]}
      />,
      { route: "/packets?source=aa&sort=time&page=3&since=1&until=2" },
    );
    const links = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(links).toEqual([
      "/packets?sort=time&since=1&until=2",
      "/packets?source=aa&sort=time",
    ]);
  });
});

describe("NoMatches", () => {
  it.each([
    ["/x?search=a&sort=time&page=2", "/x?sort=time"],
    // The remembered observers must not come back.
    ["/x?observed_by=aa", "/x?observed_by=all"],
    // These widen a list, so they stay.
    ["/x?search=a&route_type=all&include_spam=true", "/x?route_type=all&include_spam=true"],
  ])("clears what may hide results in %s", (route, target) => {
    renderWithProviders(<NoMatches basePath="/x">none</NoMatches>, { route });
    expect(screen.getByTestId("clear-filters")).toHaveAttribute("href", target);
  });

  it("offers nothing when no filter is set", () => {
    renderWithProviders(<NoMatches basePath="/x">none</NoMatches>, {
      route: "/x?sort=time&page=9&observed_by=all",
    });
    expect(screen.queryByTestId("clear-filters")).toBeNull();
  });
});
