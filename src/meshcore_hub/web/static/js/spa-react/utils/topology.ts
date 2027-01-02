import { ChartColors } from "@/utils/charts";

export type PathStatus = "unique" | "inferred" | "ambiguous" | "unknown";

export interface TopologyNode {
  public_key: string;
  name: string | null;
  adv_type: string | null;
}

export interface RepeaterStats {
  /** Place by packets, whatever the search and sort order. */
  rank: number;
  node: TopologyNode | null;
  hashes: string[];
  status: PathStatus;
  candidates: TopologyNode[];
  packet_count: number;
  inferred_count: number;
  share: number;
  daily_average: number;
  last_seen: string;
}

export interface RepeaterList {
  days: number;
  total_packets: number;
  unmatched_packets: number;
  total: number;
  ambiguous_count: number;
  unknown_count: number;
  items: RepeaterStats[];
}

export interface RelayNeighbour {
  node: TopologyNode;
  status: PathStatus;
  received_count: number;
  sent_count: number;
  snr_avg: number | null;
  last_seen: string;
}

export interface NodeRelayStats {
  public_key: string;
  days: number;
  hashes: string[];
  shared_hashes: string[];
  packet_count: number;
  inferred_count: number;
  first_hop_share: number;
  last_hop_share: number;
  last_seen: string | null;
  daily: { date: string; count: number }[];
  hourly: number[];
  hourly_days: number;
  neighbours: RelayNeighbour[];
}

export interface TopologyLink {
  source: string;
  target: string;
  status: PathStatus;
  packet_count: number;
  forward_count: number;
  reverse_count: number;
  snr_avg: number | null;
  last_seen: string;
}

export interface TopologyLinks {
  days: number;
  min_packets: number;
  items: TopologyLink[];
  hidden_count: number;
}

export type SnrBand = "strong" | "fair" | "weak" | "unknown";

export function snrBand(snr: number | null): SnrBand {
  if (snr == null) return "unknown";
  if (snr >= 0) return "strong";
  return snr >= -10 ? "fair" : "weak";
}

export const SNR_BAND_COLORS: Record<SnrBand, string> = {
  strong: ChartColors.quality.clear,
  fair: ChartColors.quality.marginal,
  weak: ChartColors.quality.failing,
  unknown: "#475569",
};

/** Leaflet path style: width by traffic, colour by SNR, dashed if inferred. */
export function linkStyle(link: TopologyLink) {
  return {
    color: SNR_BAND_COLORS[snrBand(link.snr_avg)],
    weight: Math.min(8, 1.5 + Math.log10(Math.max(1, link.packet_count)) * 1.8),
    opacity: 0.75,
    dashArray: link.status === "inferred" ? "6 6" : undefined,
  };
}

export function nodeLabel(node: TopologyNode): string {
  return node.name || node.public_key.slice(0, 12);
}

export function formatPercent(fraction: number): string {
  return new Intl.NumberFormat(undefined, {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(fraction);
}
