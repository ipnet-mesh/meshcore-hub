import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  ObserverIcons,
  ObserverFilterBadges,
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

describe("ObserverFilterBadges", () => {
  const observers = [
    { id: "aaa", name: "Alpha" },
    { id: "bbb", name: "Bravo" },
  ];

  it("renders nothing when there is no choice to make", () => {
    const { container } = render(
      <ObserverFilterBadges
        areas={[]}
        observers={observers.slice(0, 1)}
        selected={[]}
        onChange={() => {}}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("adds, removes and clears observers", () => {
    const onChange = vi.fn();
    render(
      <ObserverFilterBadges
        areas={[]}
        observers={observers}
        selected={["aaa"]}
        onChange={onChange}
      />,
    );
    const all = screen.getByTestId("observer-all");
    const alpha = screen.getByRole("button", { name: "Alpha" });
    expect(all).toHaveAttribute("aria-pressed", "false");
    expect(alpha).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Bravo" }));
    expect(onChange).toHaveBeenLastCalledWith(["aaa", "bbb"]);
    fireEvent.click(alpha);
    expect(onChange).toHaveBeenLastCalledWith([]);
    fireEvent.click(all);
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("offers area codes when there are any", () => {
    const onChange = vi.fn();
    const areas = [
      { id: "iata:NWI", name: "NWI" },
      { id: "iata:STN", name: "STN" },
    ];
    const props = { observers, selected: ["aaa"], onChange };
    const { rerender } = render(
      <ObserverFilterBadges areas={[]} {...props} />,
    );
    expect(screen.queryByTestId("observer-iata")).toBeNull();
    rerender(<ObserverFilterBadges areas={areas} {...props} />);
    fireEvent.click(screen.getByText("STN"));
    expect(onChange).toHaveBeenLastCalledWith(["aaa", "iata:STN"]);
  });
});
