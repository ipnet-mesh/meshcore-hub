import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it } from "vitest";

import { Pagination } from "@/components/Pagination";

function renderWithRouter(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

describe("Pagination", () => {
  it("renders nothing when totalPages <= 1", () => {
    const { container } = renderWithRouter(
      <Pagination page={1} totalPages={1} basePath="/nodes" />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("disables previous on the first page and enables next", () => {
    renderWithRouter(<Pagination page={1} totalPages={3} basePath="/nodes" />);
    expect(screen.getByText("common.previous").closest("button")).toBeDisabled();
    expect(screen.getByText("common.next").closest("a")).not.toBeNull();
  });

  it("disables next on the last page", () => {
    renderWithRouter(<Pagination page={3} totalPages={3} basePath="/nodes" />);
    expect(screen.getByText("common.next").closest("button")).toBeDisabled();
    expect(screen.getByText("common.previous").closest("a")).not.toBeNull();
  });

  it("marks the current page button as active", () => {
    renderWithRouter(<Pagination page={2} totalPages={3} basePath="/nodes" />);
    expect(screen.getByText("2").closest("button")).toHaveClass("btn-active");
  });

  it("renders ellipsis for far-away pages", () => {
    renderWithRouter(<Pagination page={5} totalPages={20} basePath="/nodes" />);
    expect(screen.getAllByText("...").length).toBeGreaterThanOrEqual(1);
  });

  it("preserves extra params in page URLs", () => {
    renderWithRouter(
      <Pagination
        page={2}
        totalPages={5}
        basePath="/nodes"
        params={{ search: "foo", tag: ["a", "b"] }}
      />,
    );
    const nextHref = screen.getByText("common.next").closest("a")?.getAttribute("href");
    expect(nextHref).toContain("page=3");
    expect(nextHref).toContain("search=foo");
    expect(nextHref).toContain("tag=a");
    expect(nextHref).toContain("tag=b");
  });
});

describe("page size", () => {
  const Address = () => <output>{useLocation().search}</output>;
  const renderSizes = (total: number, limit: string) =>
    renderWithRouter(
      <>
        <Pagination
          page={2}
          totalPages={Math.ceil(total / Number(limit))}
          total={total}
          basePath="/nodes"
          params={{ search: "a b", limit }}
        />
        <Address />
      </>,
    );

  it("changes the size, keeps the filters and returns to the first page", () => {
    renderSizes(45, "20");
    fireEvent.change(screen.getByTestId("page-size"), {
      target: { value: "50" },
    });
    expect(screen.getByRole("status")).toHaveTextContent("?search=a+b&limit=50");
  });

  it("stays available when everything fits on one page", () => {
    renderSizes(45, "100");
    expect(screen.queryByTestId("pagination")).toBeNull();
    expect(screen.getByTestId("page-size")).toHaveValue("100");
  });

  it("is left out of short lists, and shows unusual sizes", () => {
    renderSizes(5, "20");
    expect(screen.queryByTestId("page-size")).toBeNull();
    renderSizes(45, "10");
    expect(screen.getByTestId("page-size")).toHaveValue("10");
  });
});
