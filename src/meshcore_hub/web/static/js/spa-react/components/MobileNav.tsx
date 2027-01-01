import { useTranslation } from "react-i18next";

import { IconHome, IconMenu } from "@/components/icons";
import { NavItemLink } from "@/components/NavItemLink";
import { useNavEntries } from "@/hooks/useNavItems";
import type { NavItem } from "@/hooks/useNavItems";
import { usePopover } from "@/hooks/usePopover";

/** Menu button for small screens, showing every link under its group. */
export function MobileNav() {
  const { t } = useTranslation();
  const entries = useNavEntries();
  const { open, close, panelId, rootProps, buttonProps } = usePopover();

  const home: NavItem = {
    href: "/",
    label: t("entities.home"),
    icon: <IconHome className="h-4 w-4" />,
  };
  const links = [home, ...entries.filter((entry) => "href" in entry)];
  const sections = [
    { label: "", items: links },
    ...entries.filter((entry) => "items" in entry),
  ];

  return (
    <div {...rootProps} className="relative lg:hidden">
      <button
        {...buttonProps}
        data-testid="mobile-nav-toggle"
        className="btn btn-ghost"
        aria-label={t("nav.menu")}
      >
        <IconMenu className="h-5 w-5" />
      </button>
      {open && (
        <div
          id={panelId}
          data-testid="mobile-nav-menu"
          className="mobile-nav absolute right-0 top-full z-50 mt-3 p-2 w-80 max-w-[calc(100vw-1rem)] max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain surface-floating"
        >
          {sections.map(({ label, items }) => (
            <section key={label} aria-label={label || undefined}>
              {label && (
                <h2 className="px-3 pt-2 text-xs font-semibold opacity-60">
                  {label}
                </h2>
              )}
              <ul className="menu w-full p-0 grid grid-cols-2">
                {items.map((item) => (
                  <li key={item.href} className="min-w-0">
                    <NavItemLink item={item} onClick={close} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
