import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useAppConfig } from "@/context/AppConfigContext";
import {
  IconAdvertisements,
  IconChannel,
  IconDashboard,
  IconGlobe,
  IconMap,
  IconMembers,
  IconMessages,
  IconNodes,
  IconPackets,
  IconPage,
  IconPath,
  IconPulse,
  IconRepeater,
  IconSmile,
} from "@/components/icons";

export interface NavItem {
  href: string;
  label: string;
  icon: ReactNode;
}

/** A link, or a titled group of links. */
export type NavEntry = NavItem | { label: string; icon: ReactNode; items: NavItem[] };

/** The main menu, without pages that are turned off. */
export function useNavEntries(): NavEntry[] {
  const { t } = useTranslation();
  const config = useAppConfig();
  const features = config.features ?? {};

  const page = (
    feature: string,
    href: string,
    label: string,
    Icon: (props: { className?: string }) => ReactNode,
    color: string,
  ): NavItem[] =>
    features[feature] === false
      ? []
      : [{ href, label, icon: <Icon className={`h-4 w-4 nav-icon-${color}`} /> }];

  const customPages: NavItem[] =
    features.pages === false
      ? []
      : (config.custom_pages ?? []).map((custom) => ({
          href: custom.url,
          label: custom.title,
          icon: <IconPage className="h-4 w-4" />,
        }));

  const groups = [
    {
      label: t("nav.network"),
      icon: <IconGlobe className="h-4 w-4" />,
      items: [
        ...page("nodes", "/nodes", t("entities.nodes"), IconNodes, "nodes"),
        ...page("topology", "/repeaters", t("entities.repeaters"), IconRepeater, "repeaters"),
        ...page("routes", "/routes", t("entities.routes"), IconPath, "routes"),
      ],
    },
    {
      label: t("nav.activity"),
      icon: <IconPulse className="h-4 w-4" />,
      items: [
        ...page("advertisements", "/advertisements", t("entities.advertisements"), IconAdvertisements, "adverts"),
        ...page("messages", "/messages", t("entities.messages"), IconMessages, "messages"),
        ...page("channels", "/channels", t("entities.channels"), IconChannel, "channels"),
        ...page("packets", "/packets", t("entities.packets"), IconPackets, "packets"),
      ],
    },
    {
      label: t("nav.community"),
      icon: <IconSmile className="h-4 w-4" />,
      items: [
        ...page("members", "/members", t("entities.members"), IconMembers, "members"),
        ...customPages,
      ],
    },
  ];

  return [
    ...page("dashboard", "/dashboard", t("entities.dashboard"), IconDashboard, "dashboard"),
    ...page("map", "/map", t("entities.map"), IconMap, "map"),
    // A group of one is just a link, and an empty one is left out.
    ...groups.flatMap((group): NavEntry[] =>
      group.items.length > 1 ? [group] : group.items,
    ),
  ];
}
