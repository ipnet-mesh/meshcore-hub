import { Link } from "react-router";

import { useAppConfig } from "@/context/AppConfigContext";
import { useNavEntries } from "@/hooks/useNavItems";
import { AuthSection } from "@/components/AuthSection";
import { GlobalSearch } from "@/components/GlobalSearch";
import { MobileNav } from "@/components/MobileNav";
import { NavGroup } from "@/components/NavGroup";
import { NavItemLink } from "@/components/NavItemLink";
import { ThemeToggle } from "@/components/ThemeToggle";

export function Navbar() {
  const config = useAppConfig();
  const entries = useNavEntries();
  const logoClass = `theme-logo${
    config.logo_invert_light ? " theme-logo--invert-light" : ""
  } h-6 w-6 mr-2 shrink-0`;

  return (
    <div className="navbar app-navbar">
      <div className="navbar-start">
        <Link to="/" className="btn btn-ghost text-lg font-semibold tracking-tight max-w-full flex-nowrap justify-start">
          <img src={config.logo_url} alt={config.network_name} className={logoClass} />
          <span className="truncate">{config.network_name}</span>
        </Link>
      </div>
      <div className="navbar-center hidden lg:flex">
        <ul className="menu menu-horizontal px-1">
          {entries.map((entry) =>
            "items" in entry ? (
              <NavGroup key={entry.label} {...entry} />
            ) : (
              <li key={entry.href}>
                <NavItemLink item={entry} />
              </li>
            ),
          )}
        </ul>
      </div>
      <div className="navbar-end gap-1 pr-2">
        {!config.system_maintenance && <GlobalSearch />}
        <ThemeToggle />
        {config.oidc_enabled && !config.system_maintenance && <AuthSection />}
        <MobileNav />
      </div>
    </div>
  );
}
