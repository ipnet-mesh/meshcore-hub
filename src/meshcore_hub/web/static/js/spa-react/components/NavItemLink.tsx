import { NavLink } from "react-router";

import type { NavItem } from "@/hooks/useNavItems";

interface NavItemLinkProps {
  item: NavItem;
  onClick?: () => void;
}

/** One main menu link, highlighted while its page is open. */
export function NavItemLink({ item, onClick }: NavItemLinkProps) {
  return (
    <NavLink
      to={item.href}
      end={item.href === "/"}
      data-testid="nav-link"
      data-nav-href={item.href}
      className={({ isActive }) => (isActive ? "active" : undefined)}
      onClick={onClick}
    >
      {item.icon} {item.label}
    </NavLink>
  );
}
