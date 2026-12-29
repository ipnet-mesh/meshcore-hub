import type { ComponentType, ReactNode } from "react";
import { useAppConfig } from "@/context/AppConfigContext";

export function PageHeader({
  title,
  icon: Icon,
  children,
}: {
  title: ReactNode;
  icon?: ComponentType<{ className?: string }>;
  children?: ReactNode;
}) {
  const config = useAppConfig();
  const tz = config.timezone || "";
  return (
    <div className="flex items-center justify-between mb-6">
      <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight flex items-center gap-2.5">
        {Icon && <Icon className="h-7 w-7" />}
        {title}
      </h1>
      <div className="flex items-center gap-2">
        {tz && tz !== "UTC" && (
          <span className="text-sm opacity-70">{tz}</span>
        )}
        {children}
      </div>
    </div>
  );
}
