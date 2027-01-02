import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { canvas } from "leaflet";
import { Polyline, Popup } from "react-leaflet";

import { PathStatusBadge } from "@/components/PathStatusBadge";
import { formatNumber, formatRelativeTime } from "@/utils/format";
import { linkStyle, type TopologyLink } from "@/utils/topology";

export interface LinkEndpoint {
  public_key: string;
  name: string | null;
  lat: number;
  lon: number;
}

/** Radio links between the given nodes; links to other nodes are skipped. */
export function TopologyLayer({
  links,
  nodes,
}: {
  links: TopologyLink[];
  nodes: LinkEndpoint[];
}) {
  const { t } = useTranslation();
  const renderer = useMemo(() => canvas({ padding: 0.5, tolerance: 5 }), []);
  const byKey = useMemo(
    () => new Map(nodes.map((node) => [node.public_key, node])),
    [nodes],
  );

  return links.map((link) => {
    const source = byKey.get(link.source);
    const target = byKey.get(link.target);
    if (!source || !target) return null;
    const directions: [LinkEndpoint, LinkEndpoint, number][] = [
      [source, target, link.forward_count],
      [target, source, link.reverse_count],
    ];
    return (
      <Polyline
        key={`${link.source}-${link.target}`}
        positions={[
          [source.lat, source.lon],
          [target.lat, target.lon],
        ]}
        pathOptions={{ ...linkStyle(link), renderer }}
      >
        <Popup>
          <div className="space-y-1">
            {directions.map(([from, to, count]) => (
              <div key={from.public_key}>
                <Link to={`/nodes/${from.public_key}`}>
                  {from.name || from.public_key.slice(0, 12)}
                </Link>
                {" → "}
                <Link to={`/nodes/${to.public_key}`}>
                  {to.name || to.public_key.slice(0, 12)}
                </Link>
                : {formatNumber(count)}
              </div>
            ))}
            {link.snr_avg != null && (
              <div>
                {t("common.snr_db")}: {link.snr_avg.toFixed(1)}
              </div>
            )}
            <div>
              {t("common.last_seen_label")} {formatRelativeTime(link.last_seen)}
            </div>
            <PathStatusBadge status={link.status} />
          </div>
        </Popup>
      </Polyline>
    );
  });
}
