/** Long-range dashboard statistics, as the API returns them. */

import type { BreakdownBucket } from "@/utils/charts";

export const STATS_RANGES = ["7d", "30d", "90d", "1y", "all"] as const;
export type StatsRange = (typeof STATS_RANGES)[number];
export const DEFAULT_RANGE: StatsRange = "7d";

export function parseStatsRange(value: string | null): StatsRange {
  return STATS_RANGES.find((range) => range === value) ?? DEFAULT_RANGE;
}

/** The recorded part of a range. Days are `YYYY-MM-DD` in UTC. */
export interface StatsPeriod {
  start: string | null;
  end: string | null;
  recorded_since: string | null;
  /** Recording began after the range did. */
  shortened: boolean;
}

export interface TrendPoint {
  start: string;
  end: string;
  /** Null if nothing was recorded. */
  count: number | null;
  complete: boolean;
}

export interface Trend extends StatsPeriod {
  step: "day" | "week" | "month";
  data: TrendPoint[];
  total: number | null;
  previous_total: number | null;
  /** First day whose individual events are all still held. */
  available_from: string | null;
}

export interface Breakdown extends StatsPeriod {
  data: BreakdownBucket[];
}

export interface BusiestHours extends StatsPeriod {
  /** Monday to Sunday, each with 24 hours. */
  averages: (number | null)[][];
}

export interface TopNode {
  public_key: string;
  count: number;
  name: string | null;
  tag_name: string | null;
  exists: boolean;
}

export interface TopNodes extends StatsPeriod {
  data: TopNode[];
}

export interface ActivityRecord {
  total: number;
  busiest: { date: string; count: number } | null;
  since: string;
}

export type DashboardRecords = Record<
  "packets" | "messages" | "adverts" | "active_nodes",
  ActivityRecord | null
>;

/** Change in percent, or null when there is nothing to compare with. */
export function percentChange(
  total: number | null | undefined,
  previous: number | null | undefined,
): number | null {
  if (total == null || !previous) return null;
  return Math.round(((total - previous) / previous) * 100);
}

/** Whether the events behind a point can still be listed. */
export function canDrillDown(point: TrendPoint, trend: Trend): boolean {
  return (
    !!point.count &&
    !!trend.available_from &&
    point.start >= trend.available_from
  );
}

/** A day formatted in UTC, as statistics are not in the site's time zone. */
export function formatDay(
  day: string,
  locale: string,
  options: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    year: "numeric",
  },
): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString(locale, { ...options, timeZone: "UTC" });
}
