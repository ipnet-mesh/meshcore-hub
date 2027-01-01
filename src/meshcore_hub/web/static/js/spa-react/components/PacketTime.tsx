import type { ReactNode } from "react";
import { Link } from "react-router";

/** Reception time, linked to the packet when there is one. */
export function PacketTime({
  to,
  children,
}: {
  to: string | null;
  children: ReactNode;
}) {
  if (!to) return <>{children}</>;
  return (
    <Link to={to} className="link link-hover">
      {children}
    </Link>
  );
}
