import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  ObserverIcons,
  ObserverFilter,
} from "@/components/ObserverBadges";

describe("ObserverIcons", () => {
  it("renders nothing when observers is empty", () => {
    const { container } = render(<ObserverIcons observers={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders the count and a tooltip with resolved names", () => {
    render(
      <ObserverIcons
        observers={[
          { tag_name: "Alpha", public_key: "aaa" },
          { name: "Beta", public_key: "bbb" },
        ]}
      />,
    );
    const badge = screen.getByText("2");
    expect(badge.closest("[title]")).toHaveAttribute("title", "Alpha, Beta");
  });
});

describe("ObserverFilter", () => {
  const observers = [
    { id: "aaa", name: "Alpha" },
    { id: "bbb", name: "Bravo" },
  ];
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
