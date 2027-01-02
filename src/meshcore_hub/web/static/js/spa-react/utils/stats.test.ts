import { describe, expect, it } from "vitest";

import {
  canDrillDown,
  formatDay,
  parseStatsRange,
  percentChange,
  type Trend,
  type TrendPoint,
} from "@/utils/stats";

describe("parseStatsRange", () => {
  it.each([
    ["30d", "30d"],
    ["all", "all"],
    [null, "7d"],
    ["bogus", "7d"],
  ])("reads %s as %s", (value, expected) => {
    expect(parseStatsRange(value)).toBe(expected);
  });
});

describe("percentChange", () => {
  it.each([
    [112, 100, 12],
    [50, 100, -50],
    [100, 100, 0],
    [0, 100, -100],
    [100, 0, null],
    [100, null, null],
    [null, 100, null],
  ])("compares %s with %s", (total, previous, expected) => {
    expect(percentChange(total, previous)).toBe(expected);
  });
});

describe("canDrillDown", () => {
  const point: TrendPoint = {
    start: "2026-07-05",
    end: "2026-07-11",
    count: 3,
    complete: true,
  };
  const trend = (available_from: string | null) => ({ available_from }) as Trend;

  it("needs every event of the point to be held", () => {
    expect(canDrillDown(point, trend("2026-07-05"))).toBe(true);
    expect(canDrillDown(point, trend("2026-07-06"))).toBe(false);
    expect(canDrillDown(point, trend(null))).toBe(false);
  });

  it("needs something to list", () => {
    expect(canDrillDown({ ...point, count: 0 }, trend("2026-01-01"))).toBe(false);
    expect(canDrillDown({ ...point, count: null }, trend("2026-01-01"))).toBe(false);
  });
});

it("formats days in UTC", () => {
  expect(formatDay("2026-07-05", "en-US")).toBe("Jul 5, 2026");
});
