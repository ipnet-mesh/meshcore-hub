/** Date filters as they appear in the address, and as the API wants them. */

export const PERIODS = { "24h": 24, "7d": 7 * 24, "30d": 30 * 24 } as const;
export type Period = keyof typeof PERIODS;

export interface DateRange {
  /** A period up to now, or empty. */
  period: Period | "";
  /** First and last day, as `YYYY-MM-DD` in the site's time zone, or empty. */
  since: string;
  until: string;
}

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

function validDay(value: string | null): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T00:00:00Z`);
  // Reject days that roll over, such as 31 February.
  return !isNaN(date.getTime()) && date.toISOString().startsWith(value)
    ? value
    : "";
}

export function parseDateRange(params: URLSearchParams): DateRange {
  const period = params.get("period") ?? "";
  if (Object.hasOwn(PERIODS, period)) {
    return { period: period as Period, since: "", until: "" };
  }
  const since = validDay(params.get("since"));
  const until = validDay(params.get("until"));
  return since && until && since > until
    ? { period: "", since: until, until: since }
    : { period: "", since, until };
}

/** How far a time zone is ahead of UTC at a moment. */
function zoneOffset(time: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(time)
      .map(({ type, value }) => [type, Number(value)]),
  );
  return (
    Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    ) - time
  );
}

function startOfDay(day: string, timeZone: string, addDays = 0): number {
  const utc = Date.parse(`${day}T00:00:00Z`) + addDays * 24 * HOUR_MS;
  // The offset at midnight may differ from the one at the first guess.
  const guess = utc - zoneOffset(utc, timeZone);
  return utc - zoneOffset(guess, timeZone);
}

/** Timestamps for the API. Periods move on by the minute, so caches can help. */
export function dateRangeToApi(
  { period, since, until }: DateRange,
  timeZone: string,
  now = Date.now(),
): { since?: string; until?: string } {
  const iso = (time: number) => new Date(time).toISOString();
  if (period) {
    const end = Math.floor(now / MINUTE_MS) * MINUTE_MS;
    return { since: iso(end - PERIODS[period] * HOUR_MS) };
  }
  return {
    ...(since && { since: iso(startOfDay(since, timeZone)) }),
    ...(until && { until: iso(startOfDay(until, timeZone, 1) - 1) }),
  };
}
