import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { getNodeEmoji } from "@/utils/format";

interface NodeDisplayProps {
  name: string | null;
  description?: string | null;
  publicKey: string;
  advType: string | null;
  /** Area code, for observers that report one. */
  iata?: string | null;
  size?: "sm" | "base";
}

export function NodeDisplay({
  name,
  description,
  publicKey,
  advType,
  iata,
  size = "base",
}: NodeDisplayProps) {
  const { t } = useTranslation();
  const emoji = getNodeEmoji(name, advType);
  const nameSize = size === "sm" ? "text-sm" : "text-base";

  return (
    <div className="flex items-center gap-2 min-w-0">
      <span
        className="text-lg flex-shrink-0"
        title={advType || t("node_types.unknown")}
      >
        {emoji}
      </span>
      <div className="min-w-0">
        {name ? (
          <>
            <div className={`font-medium ${nameSize} truncate`}>{name}</div>
            {description && (
              <div className="text-xs opacity-70 truncate">{description}</div>
            )}
          </>
        ) : (
          <div className={`font-mono ${nameSize} truncate`}>
            {publicKey.slice(0, 16)}...
          </div>
        )}
      </div>
      {iata && (
        <span
          className="badge badge-sm badge-ghost flex-shrink-0"
          title={t("common.iata")}
          data-testid="node-iata"
        >
          {iata}
        </span>
      )}
    </div>
  );
}

interface NodeLinkProps extends NodeDisplayProps {
  className?: string;
}

export function NodeLink({ className, ...display }: NodeLinkProps) {
  return (
    <Link
      to={`/nodes/${display.publicKey}`}
      className={className ?? "link link-hover"}
    >
      <NodeDisplay {...display} />
    </Link>
  );
}
