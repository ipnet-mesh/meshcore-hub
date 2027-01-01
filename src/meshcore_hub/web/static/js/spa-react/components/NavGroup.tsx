import type { ReactNode } from "react";
import { useLocation } from "react-router";

import { IconChevronDown } from "@/components/icons";
import { NavItemLink } from "@/components/NavItemLink";
import type { NavItem } from "@/hooks/useNavItems";
import { usePopover } from "@/hooks/usePopover";

interface NavGroupProps {
  label: string;
  icon: ReactNode;
  items: NavItem[];
}

/** Desktop menu button that opens a list of related pages. */
export function NavGroup({ label, icon, items }: NavGroupProps) {
  const { pathname } = useLocation();
  const { open, close, panelId, rootProps, buttonProps } = usePopover();
  const active = items.some(
    ({ href }) => pathname === href || pathname.startsWith(`${href}/`),
  );

  return (
    <li {...rootProps}>
      <button
        {...buttonProps}
        data-testid="nav-group"
        className={active ? "active" : undefined}
      >
        {icon} {label}
        <IconChevronDown
          className={`h-3 w-3 opacity-60 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <ul
          id={panelId}
          className="menu flex-nowrap absolute left-0 top-full z-50 ms-0 mt-2 p-2 w-max min-w-44 max-w-72 max-h-[calc(100dvh-5rem)] overflow-y-auto surface-floating before:hidden"
        >
          {items.map((item) => (
            <li key={item.href}>
              <NavItemLink item={item} onClick={close} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
