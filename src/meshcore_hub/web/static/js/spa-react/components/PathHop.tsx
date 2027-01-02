import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { Loading, WarningBadge } from "@/components/Alerts";
import { FeatureLink } from "@/components/EntityLinks";
import { FloatingPanel } from "@/components/FloatingPanel";
import { apiGet } from "@/utils/api";
import { formatNumber, resolveNodeName, truncateKey } from "@/utils/format";
import { nodesUrl, nodeUrl, packetsUrl } from "@/utils/links";
import { qk } from "@/utils/queryKeys";

const NODE_LIMIT = 8;

interface NodeItem {
  public_key: string;
  name: string | null;
  tags?: { key: string; value: string }[];
}

interface NodesResponse {
  items: NodeItem[];
  total: number;
}

function HopNodes({ hash, onClose }: { hash: string; onClose: () => void }) {
  const { t } = useTranslation();
  const params = {
    pubkey_prefix: hash,
    sort: "name",
    order: "asc",
    limit: NODE_LIMIT,
  };
  const { data, error } = useQuery({
    queryKey: qk.nodes.list(params),
    queryFn: ({ signal }) =>
      apiGet<NodesResponse>("/api/v1/nodes", params, { signal }),
  });

  if (error) {
    return (
      <div className="p-3">
        <WarningBadge message={error.message} />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="p-3">
        <Loading />
      </div>
    );
  }
  const nodes = [...(data.items ?? [])].sort((a, b) =>
    resolveNodeName(a).localeCompare(resolveNodeName(b)),
  );
  if (nodes.length === 0) {
    return (
      <div className="px-3 py-4 text-sm opacity-70 text-center">
        {t("packets.path_no_nodes")}
      </div>
    );
  }
  const moreCount = (data.total || 0) - nodes.length;
  return (
    <ul className="menu menu-sm w-full">
      {nodes.map((node) => (
        <li key={node.public_key}>
          <Link
            to={nodeUrl(node.public_key)}
            onClick={onClose}
            data-testid="path-node-link"
            className="flex flex-col items-start gap-0"
          >
            <span className="text-sm">{resolveNodeName(node)}</span>
            <span className="font-mono text-xs opacity-70">
              {truncateKey(node.public_key, 16)}
            </span>
          </Link>
        </li>
      ))}
      {moreCount > 0 && (
        <li>
          <Link
            to={nodesUrl({ pubkey_prefix: hash })}
            onClick={onClose}
            data-testid="path-nodes-view-all"
            className="text-xs opacity-70"
          >
            {t("packets.path_nodes_more", { count: formatNumber(moreCount) })}
          </Link>
        </li>
      )}
    </ul>
  );
}

/** One hop of a path; opens the nodes it may stand for. */
export function PathHop({
  hash,
  className = "badge-primary",
}: {
  hash: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = () => setAnchor(null);

  return (
    <>
      <button
        type="button"
        className={`badge badge-sm font-mono text-xs cursor-pointer ${className}`}
        data-testid="path-hop"
        data-hash={hash}
        aria-haspopup="dialog"
        aria-expanded={anchor !== null}
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
      >
        {hash}
      </button>
      {anchor && (
        <FloatingPanel
          anchor={anchor}
          onClose={close}
          label={t("packets.path_nodes_title", { hash })}
          data-testid="path-nodes-popover"
        >
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-base-200 sticky top-0 bg-base-100 rounded-t-box">
            <span className="text-xs font-semibold uppercase opacity-70">
              {t("packets.path_nodes_title", { hash })}
            </span>
            <button
              type="button"
              className="btn btn-xs btn-ghost btn-circle"
              aria-label={t("common.close")}
              onClick={close}
            >
              ✕
            </button>
          </div>
          <HopNodes hash={hash} onClose={close} />
          <FeatureLink
            feature="packets"
            to={packetsUrl({ path_node: hash })}
            className="link link-hover block px-3 py-2 text-xs border-t border-base-200"
          >
            {t("packets.path_node_packets", { hash })}
          </FeatureLink>
        </FloatingPanel>
      )}
    </>
  );
}
