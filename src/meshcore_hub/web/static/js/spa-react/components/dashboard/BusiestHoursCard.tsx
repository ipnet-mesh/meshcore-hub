import { useState } from "react";
import { useTranslation } from "react-i18next";

import { IconClock } from "@/components/icons";
import { useAppConfig } from "@/context/AppConfigContext";
import { useDashboardStats, usePeriodText } from "@/hooks/useDashboardStats";
import { formatNumber } from "@/utils/format";
import { formatDay, type BusiestHours, type StatsRange } from "@/utils/stats";

import { CardBody, Choice, StatsCard } from "./StatsCard";

const METRICS = [
  ["packets", "packets", "entities.packets", "--color-packets"],
  ["messages", "messages", "entities.messages", "--color-messages"],
  ["adverts", "advertisements", "entities.advertisements", "--color-adverts"],
] as const;

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const SHADES = [0, 25, 50, 75, 100];
const clock = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

// Even the quietest hour with any activity can be told from an empty one.
const shade = (share: number) =>
  `color-mix(in oklab, var(--panel-color) ${share > 0 ? Math.round(12 + share * 88) : 0}%, var(--color-base-300))`;

/** Average activity by weekday and hour, in the site's time zone. */
export function BusiestHoursCard({
  range,
  className,
}: {
  range: StatsRange;
  className?: string;
}) {
  const { t } = useTranslation();
  const periodText = usePeriodText();
  const { features, timezone_iana: tz, datetime_locale: locale } = useAppConfig();
  const metrics = METRICS.filter(([, feature]) => features?.[feature] !== false);
  const [chosen, setChosen] = useState<string>();
  const [hovered, setHovered] = useState<[day: number, hour: number]>();
  const [metric, , , colorVar] =
    metrics.find(([key]) => key === chosen) ?? metrics[0] ?? METRICS[0];
  const query = useDashboardStats<BusiestHours>(
    "busiest-hours",
    { range, metric, tz: tz || "UTC" },
    metrics.length > 0,
  );
  if (!metrics.length) return null;

  const averages = query.data?.averages ?? [];
  const peak = Math.max(0, ...averages.flat().map((count) => count ?? 0));
  const peakDay = averages.findIndex((hours) => hours.includes(peak));
  // 1 January 2024 was a Monday.
  const weekday = (day: number, style: "short" | "long") =>
    formatDay(`2024-01-0${day + 1}`, locale, { weekday: style });
  const describe = (day: number, hour: number) => {
    const count = averages[day]?.[hour];
    const time = `${weekday(day, "long")} ${clock(hour)}`;
    return count == null
      ? `${time}: ${t("dashboard.not_recorded")}`
      : `${time}: ${t("dashboard.on_average", { count: formatNumber(count) })}`;
  };

  return (
    <StatsCard
      colorVar={colorVar}
      icon={<IconClock className="h-5 w-5" />}
      title={t("dashboard.busiest_hours")}
      subtitle={periodText(range, query.data)}
      className={className}
      actions={
        metrics.length > 1 && (
          <Choice
            label={t("dashboard.busiest_hours")}
            value={metric}
            options={metrics.map(([value, , label]) => ({ value, label: t(label) }))}
            onChange={setChosen}
          />
        )
      }
    >
      <CardBody query={query} empty={!peak} className="h-52">
        {() => (
          <>
            <table
              className="w-full table-fixed border-separate border-spacing-0.5"
              onMouseLeave={() => setHovered(undefined)}
            >
              <thead>
                <tr className="text-xs opacity-70">
                  <th className="w-10">
                    <span className="sr-only">{t("dashboard.weekday")}</span>
                  </th>
                  {HOURS.map((hour) => (
                    <th key={hour} scope="col" className="font-normal text-left">
                      {hour % 6 ? (
                        <span className="sr-only">{clock(hour)}</span>
                      ) : (
                        String(hour).padStart(2, "0")
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {averages.map((hours, day) => (
                  <tr key={day}>
                    <th scope="row" className="text-xs font-normal opacity-70 text-left">
                      {weekday(day, "short")}
                    </th>
                    {hours.map((count, hour) => (
                      <td
                        key={hour}
                        className={`h-6 rounded-sm p-0 ${count === null ? "opacity-30" : ""}`}
                        style={{ background: shade((count ?? 0) / peak) }}
                        title={describe(day, hour)}
                        onMouseEnter={() => setHovered([day, hour])}
                      >
                        <span className="sr-only">
                          {count === null
                            ? t("dashboard.not_recorded")
                            : formatNumber(count)}
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex flex-wrap items-center justify-between gap-2 mt-3 text-xs">
              <span className="tabular-nums" data-testid="busiest-hour">
                {hovered
                  ? describe(...hovered)
                  : `${t("dashboard.busiest")}: ${describe(peakDay, averages[peakDay].indexOf(peak))}`}
              </span>
              <span className="flex items-center gap-1 opacity-70" aria-hidden="true">
                {t("dashboard.quieter")}
                {SHADES.map((percent) => (
                  <span
                    key={percent}
                    className="w-3 h-3 rounded-sm"
                    style={{ background: shade(percent / 100) }}
                  />
                ))}
                {t("dashboard.busier")}
              </span>
            </div>
          </>
        )}
      </CardBody>
    </StatsCard>
  );
}
