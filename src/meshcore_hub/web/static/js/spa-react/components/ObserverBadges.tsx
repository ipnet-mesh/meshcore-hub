import { useTranslation } from "react-i18next";

import { MultiSelect, type MultiSelectOption } from "@/components/MultiSelect";
import { formatNumber, truncateKey } from "@/utils/format";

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

interface ObserverFilterProps {
  /** Area codes; selecting any limits `observers` to those under them. */
  areas: MultiSelectOption[];
  observers: MultiSelectOption[];
  selected: string[];
  onChange: (selected: string[]) => void;
}

/** Pick regions, observers, or observers within the chosen regions. */
export function ObserverFilter({
  areas,
  observers,
  selected,
  onChange,
}: ObserverFilterProps) {
  const { t } = useTranslation();
  // A region may hold a single observer, so its codes must stay reachable.
  if (areas.length === 0 && observers.length < 2) return null;
  return (
    <div className="mb-4">
      <MultiSelect
        label={t("common.filter_observer_label")}
        allLabel={t("common.filter_observer_all")}
        groups={[
          {
            label: t("common.filter_observer_region"),
            options: areas.map((area) => ({
              ...area,
              title: t("common.filter_observer_iata", { code: area.name }),
            })),
          },
          {
            label: t("common.observers"),
            options: observers.map((observer) => ({
              ...observer,
              title: `${observer.name} (${truncateKey(observer.id, 8)})`,
            })),
          },
        ]}
        selected={selected}
        onChange={onChange}
      />
    </div>
  );
}
