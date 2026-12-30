import { describe, expect, it } from "vitest";

import { linkStyle, snrBand, type TopologyLink } from "@/utils/topology";

const LINK: TopologyLink = {
  source: "a",
  target: "b",
  status: "unique",
  packet_count: 1,
  forward_count: 1,
  reverse_count: 0,
  snr_avg: null,
  last_seen: "2026-01-01T00:00:00Z",
};

describe("topology helpers", () => {
  it("bands SNR and keeps unmeasured links distinct", () => {
    expect([5, 0, -10, -10.1, null].map(snrBand)).toEqual([
      "strong",
      "strong",
      "fair",
      "weak",
      "unknown",
    ]);
  });

  it("widens with traffic up to a cap", () => {
    const weight = (n: number) => linkStyle({ ...LINK, packet_count: n }).weight;
    expect(weight(100)).toBeGreaterThan(weight(1));
    expect(weight(1e9)).toBe(8);
  });

  it("dashes only inferred links", () => {
    expect(linkStyle(LINK).dashArray).toBeUndefined();
    expect(linkStyle({ ...LINK, status: "inferred" }).dashArray).toBeTruthy();
  });
});
