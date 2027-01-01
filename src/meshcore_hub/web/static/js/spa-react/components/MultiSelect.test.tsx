import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MultiSelect } from "@/components/MultiSelect";

const GROUPS = [
  { label: "Empty", options: [] },
  { label: "Codes", options: [{ id: "c1", name: "STN" }] },
  {
    label: "Names",
    options: [
      { id: "n1", name: "Alpha" },
      { id: "n2", name: "Bravo" },
    ],
  },
];

function Harness({ initial = [] }: { initial?: string[] }) {
  const [selected, setSelected] = useState(initial);
  return (
    <>
      <MultiSelect
        label="Observer"
        allLabel="All"
        groups={GROUPS}
        selected={selected}
        onChange={setSelected}
      />
      <output>{selected.join()}</output>
      <a href="#next">Next</a>
    </>
  );
}
const button = () => screen.getByRole("button", { name: /^Observer:/ });
const value = () => screen.getByRole("status").textContent;
const isOpen = () => screen.queryByTestId("multi-select-panel") !== null;

describe("MultiSelect", () => {
  it("summarises the selection on the button", () => {
    render(<Harness />);
    expect(button()).toHaveTextContent("Observer: All");
    fireEvent.click(button());
    fireEvent.click(screen.getByLabelText("Bravo"));
    expect(button()).toHaveTextContent("Observer: Bravo");
    fireEvent.click(screen.getByLabelText("STN"));
    expect(button()).toHaveTextContent("common.n_selected");
  });

  it("stays open while options are ticked, unticked and cleared", () => {
    render(<Harness initial={["n1"]} />);
    fireEvent.click(button());
    fireEvent.click(screen.getByLabelText("STN"));
    expect(value()).toBe("n1,c1");
    fireEvent.click(screen.getByLabelText("Alpha"));
    expect(value()).toBe("c1");
    fireEvent.click(screen.getByText("common.clear"));
    expect(value()).toBe("");
    expect(isOpen()).toBe(true);
    expect(button()).toHaveFocus();
    expect(screen.queryByText("common.clear")).toBeNull();
  });

  it("closes on Escape, an outside click or tabbing away", () => {
    render(<Harness />);
    fireEvent.click(button());
    const box = screen.getByLabelText("Alpha");
    box.focus();
    fireEvent.pointerDown(box);
    expect(isOpen()).toBe(true);
    fireEvent.keyDown(box, { key: "Escape" });
    expect(isOpen()).toBe(false);
    expect(button()).toHaveFocus();

    fireEvent.click(button());
    fireEvent.pointerDown(document.body);
    expect(isOpen()).toBe(false);

    fireEvent.click(button());
    screen.getByLabelText("Alpha").focus();
    fireEvent.blur(screen.getByLabelText("Alpha"), {
      relatedTarget: screen.getByText("Next"),
    });
    expect(isOpen()).toBe(false);
  });

  it("labels groups and skips empty ones", () => {
    render(<Harness />);
    fireEvent.click(button());
    expect(button()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("group", { name: "Codes" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Empty" })).toBeNull();
  });
});
