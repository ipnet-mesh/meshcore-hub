import { useState } from "react";
import { useTranslation } from "react-i18next";

import { NodeRef } from "@/components/EntityLinks";
import { FloatingPanel } from "@/components/FloatingPanel";
import { MultiSelect, type MultiSelectOption } from "@/components/MultiSelect";
import { formatNumber, truncateKey } from "@/utils/format";

interface Observer {
  tag_name?: string;
  name?: string;
  public_key: string;
}

/** Number of observers; opens the list of them. */
export function ObserverList({ observers }: { observers: Observer[] }) {
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  if (!observers || observers.length === 0) return null;
  const names = observers.map(
    (o) => o.tag_name || o.name || truncateKey(o.public_key, 8),
  );
  return (
    <>
      <button
        type="button"
        className="badge badge-sm badge-primary observer-badge cursor-pointer"
        title={names.join(", ")}
        aria-haspopup="dialog"
        aria-expanded={anchor !== null}
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
      >
        {formatNumber(observers.length)}
      </button>
      {anchor && (
        <FloatingPanel
          anchor={anchor}
          onClose={() => setAnchor(null)}
          label={t("common.observers")}
          data-testid="observer-list"
        >
          <ul className="p-3 space-y-1 text-sm">
            {observers.map((observer, i) => (
              <li key={`${observer.public_key}-${i}`} className="truncate">
                <NodeRef publicKey={observer.public_key} name={names[i]} />
              </li>
            ))}
          </ul>
        </FloatingPanel>
      )}
    </>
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
  // A choice that is in force must stay removable too.
  if (areas.length === 0 && observers.length < 2 && selected.length === 0) {
    return null;
  }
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
