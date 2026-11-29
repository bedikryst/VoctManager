/**
 * @file commandActions.ts
 * @description Curated quick-actions surfaced in the command palette. Each one
 * is an intentful navigation to where the task begins (genuine create routes
 * where they exist, e.g. /panel/projects/new; otherwise the operational
 * surface). RBAC-scoped so a chorister never sees a manager-only action.
 * @module widgets/panel-shell/command
 */

import {
  CalendarCheck,
  CalendarClock,
  CalendarOff,
  Plus,
  UserPlus,
  type LucideIcon,
} from "lucide-react";

import { NEW_PROJECT_PATH } from "@/features/projects/lib/projectListScope";

/**
 * Who an action is offered to. The copy desk is not here: it is a destination
 * in Biuro (`withCopyDesk` in `dashboard.config.tsx`), offered by capability.
 */
export type CommandActionScope = "manager" | "artist" | "all";

export interface CommandActionDef {
  readonly id: string;
  readonly labelKey: string;
  readonly defaultLabel: string;
  readonly icon: LucideIcon;
  readonly to: string;
  readonly scope: CommandActionScope;
}

export const COMMAND_ACTIONS: readonly CommandActionDef[] = [
  {
    id: "new_project",
    labelKey: "dashboard.layout.command.actions.new_project",
    defaultLabel: "Nowy projekt",
    icon: Plus,
    to: NEW_PROJECT_PATH,
    scope: "manager",
  },
  {
    id: "mark_attendance",
    labelKey: "dashboard.layout.command.actions.mark_attendance",
    defaultLabel: "Oznacz obecność",
    icon: CalendarCheck,
    to: "/panel/rehearsals",
    scope: "manager",
  },
  // The evening's read-only page, resolved through the stable address the
  // home-screen shortcut uses. Offered to everyone: the conductor reading
  // tonight's plan and the singer checking their part want the same page.
  {
    id: "next_rehearsal",
    labelKey: "dashboard.layout.command.actions.next_rehearsal",
    defaultLabel: "Najbliższa próba",
    icon: CalendarClock,
    to: "/panel/schedule/next",
    scope: "all",
  },
  {
    id: "new_artist",
    labelKey: "dashboard.layout.command.actions.new_artist",
    defaultLabel: "Nowy artysta",
    icon: UserPlus,
    to: "/panel/artists?new=1",
    scope: "manager",
  },
  {
    id: "report_absence",
    labelKey: "dashboard.layout.command.actions.report_absence",
    defaultLabel: "Zgłoś nieobecność",
    icon: CalendarOff,
    to: "/panel/schedule",
    scope: "artist",
  },
] as const;
