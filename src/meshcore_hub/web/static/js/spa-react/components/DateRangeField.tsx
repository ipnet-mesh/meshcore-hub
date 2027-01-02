import { useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";

import { FilterField, FilterSelect } from "@/components/FilterForm";
import { usePeriodLabel } from "@/hooks/useDateRange";
import { PERIODS, type DateRange, type Period } from "@/utils/dateRange";

const CUSTOM = "custom";

/** Period filter for a `FilterForm`, with a start and end day on request. */
export function DateRangeField({
  range,
  defaultLabel,
}: {
  range: DateRange;
  /** What the list covers when no period is chosen. */
  defaultLabel?: string;
}) {
  const { t } = useTranslation();
  const periodLabel = usePeriodLabel();
  const [custom, setCustom] = useState(!!(range.since || range.until));

  const day = (name: "since" | "until") => (
    <input
      type="date"
      name={name}
      defaultValue={range[name]}
      aria-label={t(`common.date_${name}`)}
      title={t(`common.date_${name}`)}
      className="input input-sm w-36"
    />
  );

  return (
    <FilterField label={t("common.date_range")}>
      <div className="flex flex-wrap items-center gap-2">
        <FilterSelect
          // Without a name it stays out of the address: the days say it all.
          name={custom ? "" : "period"}
          defaultValue={custom ? CUSTOM : range.period}
          onChange={(e) => {
            const { form, value } = e.currentTarget;
            // The form is read straight away, so it must be up to date.
            flushSync(() => setCustom(value === CUSTOM));
            if (value !== CUSTOM) form?.requestSubmit();
          }}
          options={[
            { value: "", label: defaultLabel ?? t("common.any_time") },
            ...(Object.keys(PERIODS) as Period[]).map((period) => ({
              value: period,
              label: periodLabel(period),
            })),
            { value: CUSTOM, label: t("common.custom_dates") },
          ]}
        />
        {custom && (
          <>
            {day("since")}
            <span aria-hidden="true">–</span>
            {day("until")}
          </>
        )}
      </div>
    </FilterField>
  );
}
