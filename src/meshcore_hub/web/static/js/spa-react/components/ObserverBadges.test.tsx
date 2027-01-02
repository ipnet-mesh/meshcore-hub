import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderWithProviders } from "@/test/renderWithProviders";
import {
  ObserverList,
  ObserverFilter,
} from "@/components/ObserverBadges";

describe("ObserverList", () => {
  it("renders nothing when observers is empty", () => {
    const { container } = render(<ObserverList observers={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders the count and a tooltip with resolved names", () => {
    renderWithProviders(
      <ObserverList
        observers={[
          { tag_name: "Alpha", public_key: "aaa" },
          { name: "Beta", public_key: "bbb" },
        ]}
      />,
    );
    const badge = screen.getByText("2");
    expect(badge.closest("[title]")).toHaveAttribute("title", "Alpha, Beta");

    fireEvent.click(badge);
    expect(screen.getByRole("link", { name: "Beta" })).toHaveAttribute(
      "href",
      "/nodes/bbb",
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("observer-list")).toBeNull();
    expect(badge).toHaveFocus();
  });
});

describe("ObserverFilter", () => {
  const observers = [
    { id: "aaa", name: "Alpha" },
    { id: "bbb", name: "Bravo" },
  ];
  it("keeps a choice removable when nothing else is on offer", () => {
    render(
      <ObserverFilter
        {...props}
        observers={observers.slice(0, 1)}
        selected={["aaa"]}
      />,
    );
    expect(screen.getByRole("button")).toBeInTheDocument();
  });

  const props = { areas: [], observers, selected: [], onChange: () => {} };

  it("renders nothing when there is no choice to make", () => {
    const { container } = render(
      <ObserverFilter {...props} observers={observers.slice(0, 1)} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("stays available when a region holds only one observer", () => {
    render(
      <ObserverFilter
        {...props}
        areas={[{ id: "iata:STN", name: "STN" }]}
        observers={observers.slice(0, 1)}
      />,
    );
    expect(screen.getByRole("button")).toBeInTheDocument();
  });

  it("groups area codes above observers, when there are any", () => {
    const { rerender } = render(<ObserverFilter {...props} />);
    fireEvent.click(screen.getByRole("button"));
    expect(
      screen.queryByRole("group", { name: "common.filter_observer_region" }),
    ).toBeNull();

    rerender(
      <ObserverFilter {...props} areas={[{ id: "iata:STN", name: "STN" }]} />,
    );
    const names = screen
      .getAllByRole("checkbox")
      .map((box) => box.closest("label")?.textContent);
    expect(names).toEqual(["STN", "Alpha", "Bravo"]);
  });
});
