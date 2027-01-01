import { fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { LinkRow } from "@/components/LinkRow";

function Location() {
  return <div data-testid="loc">{useLocation().pathname}</div>;
}

function renderRow(to: string | null) {
  render(
    <MemoryRouter initialEntries={["/"]}>
      <LinkRow as="div" to={to} data-testid="row">
        <span>text</span>
        <Link to="/other">other</Link>
        <button>button</button>
      </LinkRow>
      <Location />
    </MemoryRouter>,
  );
}

describe("LinkRow", () => {
  it("opens its page when clicked outside a control", () => {
    renderRow("/target");
    fireEvent.click(screen.getByText("text"));
    expect(screen.getByTestId("loc")).toHaveTextContent("/target");
  });

  it("leaves inner links and buttons alone", () => {
    renderRow("/target");
    fireEvent.click(screen.getByText("button"));
    expect(screen.getByTestId("loc").textContent).toBe("/");
    fireEvent.click(screen.getByText("other"));
    expect(screen.getByTestId("loc")).toHaveTextContent("/other");
  });

  it("does not navigate while text is selected", () => {
    const selection = vi
      .spyOn(window, "getSelection")
      .mockReturnValue({ toString: () => "text" } as Selection);
    renderRow("/target");
    fireEvent.click(screen.getByText("text"));
    expect(screen.getByTestId("loc").textContent).toBe("/");
    selection.mockRestore();
  });

  it("is plain without a target", () => {
    renderRow(null);
    expect(screen.getByTestId("row")).not.toHaveClass("cursor-pointer");
    fireEvent.click(screen.getByText("text"));
    expect(screen.getByTestId("loc").textContent).toBe("/");
  });
});
