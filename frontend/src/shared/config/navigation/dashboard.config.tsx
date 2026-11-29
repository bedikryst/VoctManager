/**
 * @file dashboard.config.tsx
 * @description Centralised navigation schema for the authenticated Dashboard.
 * Implements strict RBAC structures, i18next extraction marking, and pure component references
 * to ensure zero Layout Projection warping and flawless React rendering cycles.
 * @module shared/config/navigation/dashboard
 */

import {
  Banknote,
  Briefcase,
  Calendar,
  CalendarCheck,
  Headphones,
  IdCard,
  LayoutDashboard,
  MessageCircle,
  Music,
  PenLine,
  Users,
  Wrench,
  MapPin,
  type LucideIcon,
} from "lucide-react";

// Marker for i18next-parser to extract keys (and optionally default values).
// This remains a pure utility function.
const t = (key: string, _defaultValue?: string): string => key;

// ----------------------------------------------------------------------
// 1. CORE INTERFACES (Strict TypeScript 7.0 Protocols)
// ----------------------------------------------------------------------

export interface NavLinkItem {
  readonly to: string;
  readonly labelKey: string;
  // Crucial paradigm shift: We store the reference, not the instance.
  readonly icon: LucideIcon;
  readonly isPinned: boolean;
}

export interface NavGroup {
  readonly labelKey: string;
  readonly links: readonly NavLinkItem[];
}

// ----------------------------------------------------------------------
// 2. STANDARD NAVIGATION (Sidebar / Mobile Command Centre)
// ----------------------------------------------------------------------

/** The group of places that take the shell over; the copy desk joins it. */
const WORKSPACES_GROUP_KEY = t("dashboard.layout.groups.workspaces");

/**
 * The rail parts groups by space alone, with no labels, so each group has to
 * read as one kind of place on sight: the day's work, the registers (people,
 * crew, places, pieces), the account's own singer pages, and the workspaces
 * that take the shell over. A group's `labelKey` still feeds search.
 */
export const ADMIN_NAV_GROUPS: readonly NavGroup[] = [
  {
    labelKey: t("dashboard.layout.groups.production"),
    links: [
      {
        to: "/panel",
        icon: LayoutDashboard,
        labelKey: t("dashboard.layout.links.admin_dashboard"),
        isPinned: true,
      },
      {
        to: "/panel/projects",
        icon: Briefcase,
        labelKey: t("dashboard.layout.links.projects"),
        isPinned: true,
      },
      {
        to: "/panel/rehearsals",
        icon: CalendarCheck,
        labelKey: t("dashboard.layout.links.attendance"),
        isPinned: true,
      },
      {
        to: "/panel/messages",
        icon: MessageCircle,
        labelKey: t("dashboard.layout.links.messages"),
        isPinned: true,
      },
    ],
  },
  {
    labelKey: t("dashboard.layout.groups.data_admin"),
    links: [
      {
        to: "/panel/artists",
        icon: Users,
        labelKey: t("dashboard.layout.links.artists"),
        isPinned: false,
      },
      {
        to: "/panel/crew",
        icon: Wrench,
        labelKey: t("dashboard.layout.links.crew"),
        isPinned: false,
      },
      {
        to: "/panel/locations",
        icon: MapPin,
        labelKey: t("dashboard.layout.links.locations"),
        isPinned: false,
      },
      {
        to: "/panel/archive-management",
        icon: Music,
        labelKey: t("dashboard.layout.links.archive"),
        isPinned: true,
      },
    ],
  },
  {
    labelKey: t("dashboard.layout.groups.artist_zone"),
    links: [
      {
        to: "/panel/schedule",
        icon: Calendar,
        labelKey: t("dashboard.layout.links.schedule"),
        isPinned: false,
      },
      {
        to: "/panel/materials",
        icon: Headphones,
        labelKey: t("dashboard.layout.links.materials"),
        isPinned: false,
      },
      {
        to: "/panel/resources",
        icon: IdCard,
        labelKey: t("dashboard.layout.links.resources"),
        isPinned: false,
      },
    ],
  },
  {
    labelKey: WORKSPACES_GROUP_KEY,
    links: [
      {
        to: "/panel/finance",
        icon: Banknote,
        labelKey: t("dashboard.layout.links.finance"),
        isPinned: false,
      },
    ],
  },
] as const;

export const ARTIST_NAV_GROUPS: readonly NavGroup[] = [
  {
    labelKey: t("dashboard.layout.groups.overview"),
    links: [
      {
        to: "/panel",
        icon: LayoutDashboard,
        labelKey: t("dashboard.layout.links.artist_dashboard"),
        isPinned: true,
      },
      {
        to: "/panel/messages",
        icon: MessageCircle,
        labelKey: t("dashboard.layout.links.messages"),
        isPinned: true,
      },
    ],
  },
  {
    labelKey: t("dashboard.layout.groups.my_zone"),
    links: [
      {
        to: "/panel/schedule",
        icon: Calendar,
        labelKey: t("dashboard.layout.links.schedule"),
        isPinned: true,
      },
      {
        to: "/panel/materials",
        icon: Headphones,
        labelKey: t("dashboard.layout.links.materials"),
        isPinned: true,
      },
      {
        to: "/panel/resources",
        icon: IdCard,
        labelKey: t("dashboard.layout.links.resources"),
        isPinned: true,
      },
    ],
  },
] as const;

const COPY_DESK_LINK: NavLinkItem = {
  to: "/panel/redakcja",
  icon: PenLine,
  labelKey: t("dashboard.layout.links.copy_desk"),
  isPinned: false,
};

/**
 * The copy desk, last in the list for any account that may edit the site's
 * copy. It is a capability, not a role (`canEditSiteCopy`), so it is added to
 * either role's groups rather than written into them. Like Finanse it opens a
 * workspace that takes the shell over, so it joins Finanse's group where the
 * role has one, and stands as its own group last where it does not.
 */
export const withCopyDesk = (groups: readonly NavGroup[]): readonly NavGroup[] => {
  const last = groups.at(-1);
  if (last?.labelKey === WORKSPACES_GROUP_KEY) {
    return [...groups.slice(0, -1), { ...last, links: [...last.links, COPY_DESK_LINK] }];
  }
  return [...groups, { labelKey: t("dashboard.layout.groups.site"), links: [COPY_DESK_LINK] }];
};

// ----------------------------------------------------------------------
// 2b. MOBILE PRIMARY TABS (bottom tab bar)
// A deliberately small, role-scoped set of the most-used destinations,
// with SHORT labels purpose-built for a five-slot bar (the sidebar's
// descriptive labels are far too long for a tab). The fifth slot ("Więcej")
// opens the full sheet, so the long tail never needs to live in the bar.
// ----------------------------------------------------------------------

export interface MobilePrimaryTab {
  readonly to: string;
  readonly icon: LucideIcon;
  readonly labelKey: string;
}

export const ADMIN_MOBILE_TABS: readonly MobilePrimaryTab[] = [
  {
    to: "/panel",
    icon: LayoutDashboard,
    labelKey: t("dashboard.layout.mobile_tabs.dashboard"),
  },
  {
    to: "/panel/projects",
    icon: Briefcase,
    labelKey: t("dashboard.layout.mobile_tabs.projects"),
  },
  {
    to: "/panel/rehearsals",
    icon: CalendarCheck,
    labelKey: t("dashboard.layout.mobile_tabs.attendance"),
  },
  {
    to: "/panel/messages",
    icon: MessageCircle,
    labelKey: t("dashboard.layout.mobile_tabs.messages"),
  },
] as const;

export const ARTIST_MOBILE_TABS: readonly MobilePrimaryTab[] = [
  {
    to: "/panel",
    icon: LayoutDashboard,
    labelKey: t("dashboard.layout.mobile_tabs.dashboard"),
  },
  {
    to: "/panel/schedule",
    icon: Calendar,
    labelKey: t("dashboard.layout.mobile_tabs.schedule"),
  },
  {
    to: "/panel/materials",
    icon: Headphones,
    labelKey: t("dashboard.layout.mobile_tabs.materials"),
  },
  {
    to: "/panel/messages",
    icon: MessageCircle,
    labelKey: t("dashboard.layout.mobile_tabs.messages"),
  },
] as const;
