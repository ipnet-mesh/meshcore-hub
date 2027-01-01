import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useFilterPanel } from "@/hooks/useFilterPanel";

describe("useFilterPanel", () => {
  it("opens when filters become active, and can still be closed", () => {
    const { result, rerender } = renderHook(
      ({ active }) => useFilterPanel(active),
      { initialProps: { active: false } },
    );
    expect(result.current.open).toBe(false);
    rerender({ active: true });
    expect(result.current.open).toBe(true);
    act(() => result.current.onChange());
    expect(result.current.open).toBe(false);
    rerender({ active: true });
    expect(result.current.open).toBe(false);
  });

  it("stays open when filters are cleared", () => {
    const { result, rerender } = renderHook(
      ({ active }) => useFilterPanel(active),
      { initialProps: { active: true } },
    );
    rerender({ active: false });
    expect(result.current.open).toBe(true);
  });
});
