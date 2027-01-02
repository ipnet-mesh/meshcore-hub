import { describe, expect, it } from "vitest";

import { dateRangeToApi, parseDateRange } from "@/utils/dateRange";

const parse = (query: string) => parseDateRange(new URLSearchParams(query));
const api = (query: string, zone = "UTC", now?: number) =>
  dateRangeToApi(parse(query), zone, now);

describe("date range", () => {
  it("ignores what it does not understand", () => {
    for (const query of [
      "period=forever",
      "period=toString",
      "since=yesterday",
      "since=2026-02-31",
      "until=2026-1-1",
    ]) {
      expect(parse(query)).toEqual({ period: "", since: "", until: "" });
      expect(api(query)).toEqual({});
    }
  });

  it("puts swapped days in order", () => {
    expect(parse("since=2026-02-02&until=2026-01-01")).toMatchObject({
      since: "2026-01-01",
      until: "2026-02-02",
    });
  });

  it("counts a period back from the current minute", () => {
    const now = Date.parse("2026-01-08T12:30:45Z");
    expect(api("period=7d", "UTC", now)).toEqual({
      since: "2026-01-01T12:30:00.000Z",
    });
  });

  it("covers whole days in the site's time zone, also when clocks change", () => {
    // Clocks went forward on 29 March 2026, so that day had 23 hours.
    expect(api("since=2026-03-29&until=2026-03-29", "Europe/London")).toEqual({
      since: "2026-03-29T00:00:00.000Z",
      until: "2026-03-29T22:59:59.999Z",
    });
    expect(api("since=2026-07-01", "America/New_York")).toEqual({
      since: "2026-07-01T04:00:00.000Z",
    });
  });
});
