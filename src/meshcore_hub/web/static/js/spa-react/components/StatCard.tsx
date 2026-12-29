import type { ReactNode } from "react";
import { formatNumber } from "@/utils/format";

interface StatCardProps {
  icon: ReactNode;
  color: string;
  title: string;
  value: number | string;
  description?: string;
}

export function StatCard({
  icon,
  color,
  title,
  value,
  description,
}: StatCardProps) {
  return (
    <div
      className="stat rounded-box panel-accent !py-3"
      style={{ "--panel-color": color } as React.CSSProperties}
    >
      <div className="stat-figure icon-chip p-2.5">
        {icon}
      </div>
      <div className="stat-title">{title}</div>
      <div className="stat-value text-3xl font-semibold tabular-nums" style={{ color }}>{formatNumber(value)}</div>
      {description && <div className="stat-desc">{description}</div>}
    </div>
  );
}
