import { useState } from "react";
import { useTranslation } from "react-i18next";

import { NodeRef } from "@/components/EntityLinks";
import { IconNodes } from "@/components/icons";
import { useAppConfig } from "@/context/AppConfigContext";
import { useDashboardStats, usePeriodText } from "@/hooks/useDashboardStats";
import { formatNumber } from "@/utils/format";
import type { StatsRange, TopNodes } from "@/utils/stats";

import { CardBody, Choice, StatsCard } from "./StatsCard";

type Kind = "adverts" | "heard";

/** The nodes that sent the most adverts, or heard the most as observers. */
export function TopNodesCard({ range }: { range: StatsRange }) {
  const { t } = useTranslation();
  const { features } = useAppConfig();
  const periodText = usePeriodText();
  const kinds: Kind[] =
    features?.advertisements === false ? ["heard"] : ["adverts", "heard"];
  const [kind, setKind] = useState<Kind>(kinds[0]);
  const query = useDashboardStats<TopNodes>("top-nodes", { range, kind });
  const nodes = query.data?.data ?? [];
  const most = nodes[0]?.count ?? 1;

  return (
    <StatsCard
      colorVar="--color-nodes"
      icon={<IconNodes className="h-5 w-5" />}
      title={t("dashboard.top_nodes")}
      subtitle={`${t(`dashboard.top_${kind}_hint`)} · ${periodText(range, query.data)}`}
      actions={
        kinds.length > 1 && (
          <Choice
            label={t("dashboard.top_nodes")}
            value={kind}
            options={kinds.map((value) => ({
              value,
              label: t(`dashboard.top_${value}`),
            }))}
            onChange={setKind}
          />
        )
      }
    >
      <CardBody query={query} empty={!nodes.length} className="h-52">
        {() => (
          <ol className="grid md:grid-flow-col md:grid-rows-5 md:auto-cols-fr gap-x-8 gap-y-2 text-sm">
            {nodes.map((node, i) => (
              <li key={node.public_key} className="flex items-center gap-3 min-w-0">
                <span className="w-5 text-right opacity-50 tabular-nums">{i + 1}</span>
                <span className="flex-1 min-w-0 truncate">
                  {node.exists ? (
                    <NodeRef
                      publicKey={node.public_key}
                      name={node.tag_name || node.name}
                    />
                  ) : (
                    <span
                      className="font-mono text-xs opacity-70"
                      title={t("dashboard.node_removed")}
                    >
                      {node.public_key.slice(0, 12)}…
                    </span>
                  )}
                </span>
                <span className="w-1/4 h-2" aria-hidden="true">
                  <span
                    className="block h-full rounded-r bg-[var(--panel-color)]"
                    style={{ width: `${Math.max(2, (node.count / most) * 100)}%` }}
                  />
                </span>
                <span className="w-16 text-right tabular-nums">
                  {formatNumber(node.count)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </CardBody>
    </StatsCard>
  );
}
