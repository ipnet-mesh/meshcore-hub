import type { ReactNode } from "react";

/** List contents, dimmed while the previous results stand in for new ones. */
export function ListResults({
  stale,
  children,
}: {
  stale: boolean;
  children: ReactNode;
}) {
  return (
    <div
      aria-busy={stale}
      className={`transition-opacity ${stale ? "opacity-60" : ""}`}
    >
      {children}
    </div>
  );
}
