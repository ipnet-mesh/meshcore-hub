import { useTranslation } from "react-i18next";

import type { PathStatus } from "@/utils/topology";

const BADGE_CLASS: Record<PathStatus, string> = {
  unique: "badge-success",
  inferred: "badge-info",
  ambiguous: "badge-warning",
  unknown: "badge-ghost",
};

export function PathStatusBadge({ status }: { status: PathStatus }) {
  const { t } = useTranslation();
  return (
    <span
      className={`badge badge-sm ${BADGE_CLASS[status]}`}
      title={t(`topology.status_help.${status}`)}
    >
      {t(`topology.status.${status}`)}
    </span>
  );
}
