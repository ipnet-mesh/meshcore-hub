import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber, truncateKey, extractFirstEmoji } from "@/utils/format";

interface Observer {
  tag_name?: string;
  name?: string;
  public_key: string;
}

export function ObserverIcons({ observers }: { observers: Observer[] }) {
  if (!observers || observers.length === 0) return null;
  const names = observers.map(
    (o) => o.tag_name || o.name || truncateKey(o.public_key, 8),
  );
  const tooltip = names.join(", ");
  return (
    <span
      className="badge badge-sm badge-primary observer-badge"
      title={tooltip}
    >
      {formatNumber(observers.length)}
    </span>
  );
}

export interface FilterOption {
  id: string;
  name: string;
}

interface FilterBadgeProps {
  testId: string;
  title?: string;
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}

function FilterBadge({ testId, title, on, onClick, children }: FilterBadgeProps) {
  return (
    <button
      type="button"
      className={`badge whitespace-nowrap cursor-pointer ${
        on ? "badge-primary" : "badge-ghost"
      }`}
      aria-pressed={on}
      data-testid={testId}
      title={title}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

interface ObserverFilterBadgesProps {
  /** Area codes; each stands for every observer reporting under it. */
  areas: FilterOption[];
  observers: FilterOption[];
  selected: string[];
  onChange: (selected: string[]) => void;
}

/**
 * Pick any mix of area codes and observers; a match on either is enough and
 * none selected means all.
 */
export function ObserverFilterBadges({
  areas,
  observers,
  selected,
  onChange,
}: ObserverFilterBadgesProps) {
  const { t } = useTranslation();
  if (observers.length < 2) return null;
  const toggle = (id: string) =>
    onChange(
      selected.includes(id)
        ? selected.filter((other) => other !== id)
        : [...selected, id],
    );

  return (
    <div
      className="space-y-2 mb-4"
      role="group"
      aria-label={t("common.filter_observer_label")}
    >
      {areas.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="opacity-80 text-sm">{t("common.iata")}:</span>
          {areas.map(({ id, name }) => (
            <FilterBadge
              key={id}
              testId="observer-iata"
              title={t("common.filter_observer_iata", { code: name })}
              on={selected.includes(id)}
              onClick={() => toggle(id)}
            >
              {name}
            </FilterBadge>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <span className="opacity-80 text-sm">
          {t("common.filter_observer_label")}:
        </span>
        <FilterBadge
          testId="observer-all"
          on={selected.length === 0}
          onClick={() => onChange([])}
        >
          {t("common.filter_observer_all")}
        </FilterBadge>
        {observers.map(({ id, name }) => {
          const emoji = extractFirstEmoji(name);
          const label = emoji ? name.replace(emoji, "").trim() || name : name;
          return (
            <FilterBadge
              key={id}
              testId="observer-filter"
              title={`${name} (${truncateKey(id, 8)})`}
              on={selected.includes(id)}
              onClick={() => toggle(id)}
            >
              {emoji && <span className="mr-1">{emoji}</span>}
              {label}
            </FilterBadge>
          );
        })}
      </div>
    </div>
  );
}
