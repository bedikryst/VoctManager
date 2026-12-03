/**
 * @file dashboard.config.tsx
 * @description The panel's places outside any project, per role. The cover
 * (`ShellCover`) sets each room as its word: a manager's registers (Biblioteka,
 * Zespół, Biuro), then the person's streams (Kalendarz, Wiadomości); a singer's
 * streams, then Moja karta. Every room lists the places it holds, its entry
 * first. A room of two places heads each of its pages with both as views
 * (`PageHeader room`), so a place's label is also its view's name; Biuro holds
 * more and lists them in its index instead. The command palette offers each
 * place and each extra place, which is why a place keeps an icon: the
 * palette's rows carry one, the cover never does.
 *
 * Gates do not live here. A place's route keeps its own (`ManagerRoute`,
 * `canEditSiteCopy`); this file only decides where a destination stands.
 * @module shared/config/navigation/dashboard
 */

import {
  Banknote,
  Briefcase,
  Calendar,
  ClipboardCheck,
  Feather,
  Headphones,
  IdCard,
  LayoutDashboard,
  Library,
  MapPin,
  MessageCircle,
  Music,
  PenLine,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";

// Marker for i18next-parser to extract keys (and optionally default values).
const t = (key: string, _defaultValue?: string): string => key;

export type ShellRoomId = "library" | "ensemble" | "office" | "calendar" | "messages" | "my-card";

/**
 * Which run of the cover a room stands in. The runs are parted by a hairline:
 * a manager's registers before the streams every member has, a singer's
 * streams before their own card.
 */
export type ShellRoomKind = "register" | "stream" | "person";

export interface ShellPlace {
  readonly to: string;
  readonly labelKey: string;
  readonly icon: LucideIcon;
}

export interface ShellRoom {
  readonly id: ShellRoomId;
  readonly kind: ShellRoomKind;
  /** The room's word on the cover. */
  readonly labelKey: string;
  readonly icon: LucideIcon;
  /** Address prefixes inside the room: on any of them the room is the current place. */
  readonly owns: readonly string[];
  /** The places the room holds, its entry first. */
  readonly places: readonly ShellPlace[];
}

const LIBRARY_PATH = "/panel/archive-management";
const FINANCE_PATH = "/panel/finance";
const COPY_DESK_PATH = "/panel/redakcja";
const SCHEDULE_PATH = "/panel/schedule";
/** Biuro's Niezbędnik: the ensemble's documents, their categories and who sees them. */
export const HANDBOOK_PATH = "/panel/niezbednik";

const PLACE = {
  pieces: { to: LIBRARY_PATH, labelKey: t("dashboard.shell.places.pieces"), icon: Music },
  composers: {
    to: `${LIBRARY_PATH}/composers`,
    labelKey: t("dashboard.shell.places.composers"),
    icon: Feather,
  },
  artists: { to: "/panel/artists", labelKey: t("dashboard.layout.links.artists"), icon: Users },
  crew: { to: "/panel/crew", labelKey: t("dashboard.layout.links.crew"), icon: Wrench },
  finance: { to: FINANCE_PATH, labelKey: t("dashboard.layout.links.finance"), icon: Banknote },
  locations: { to: "/panel/locations", labelKey: t("dashboard.layout.links.locations"), icon: MapPin },
  handbook: { to: HANDBOOK_PATH, labelKey: t("dashboard.shell.places.handbook"), icon: Library },
  copyDesk: { to: COPY_DESK_PATH, labelKey: t("dashboard.layout.links.copy_desk"), icon: PenLine },
  schedule: { to: SCHEDULE_PATH, labelKey: t("dashboard.shell.places.my_schedule"), icon: Calendar },
  dates: { to: SCHEDULE_PATH, labelKey: t("dashboard.shell.places.dates"), icon: Calendar },
  seasonAttendance: {
    to: `${SCHEDULE_PATH}/attendance`,
    labelKey: t("dashboard.shell.places.season_attendance"),
    icon: ClipboardCheck,
  },
  messages: { to: "/panel/messages", labelKey: t("dashboard.layout.links.messages"), icon: MessageCircle },
  myCard: { to: "/panel/resources", labelKey: t("dashboard.layout.links.resources"), icon: IdCard },
  materials: { to: "/panel/materials", labelKey: t("dashboard.layout.links.materials"), icon: Headphones },
  projects: { to: "/panel/projects", labelKey: t("dashboard.layout.links.projects"), icon: Briefcase },
  home: { to: "/panel", labelKey: t("dashboard.layout.links.admin_dashboard"), icon: LayoutDashboard },
} as const satisfies Record<string, ShellPlace>;

const roomFrom = (
  id: ShellRoomId,
  kind: ShellRoomKind,
  labelKey: string,
  icon: LucideIcon,
  places: readonly ShellPlace[],
): ShellRoom => ({ id, kind, labelKey, icon, places, owns: places.map((place) => place.to) });

const calendarRoom = (places: readonly ShellPlace[]): ShellRoom =>
  roomFrom("calendar", "stream", t("dashboard.shell.rooms.calendar"), Calendar, places);
const MESSAGES_ROOM = roomFrom("messages", "stream", t("dashboard.shell.rooms.messages"), MessageCircle, [
  PLACE.messages,
]);

/**
 * A manager: the registers outside any project, then the streams. Every
 * project's evenings stand in Kalendarz, since which rehearsal comes next is a
 * question of time, not of office work; each evening is a page of its project.
 * A manager's Kalendarz holds two views: Terminy, the dates of every project in
 * preparation, and Frekwencja, the season's register.
 */
export const MANAGER_ROOMS: readonly ShellRoom[] = [
  roomFrom("library", "register", t("dashboard.shell.rooms.library"), Music, [
    PLACE.pieces,
    PLACE.composers,
  ]),
  roomFrom("ensemble", "register", t("dashboard.shell.rooms.ensemble"), Users, [
    PLACE.artists,
    PLACE.crew,
  ]),
  roomFrom("office", "register", t("dashboard.shell.rooms.office"), Banknote, [
    PLACE.finance,
    PLACE.locations,
    PLACE.handbook,
  ]),
  calendarRoom([PLACE.dates, PLACE.seasonAttendance]),
  MESSAGES_ROOM,
];

/** A singer: the streams, then their own card. */
export const SINGER_ROOMS: readonly ShellRoom[] = [
  calendarRoom([PLACE.schedule]),
  MESSAGES_ROOM,
  roomFrom("my-card", "person", t("dashboard.shell.rooms.my_card"), IdCard, [PLACE.myCard]),
];

/**
 * Places that are no room's: the projects' whole shelf and the songbook. The
 * palette offers them beside the rooms' places. A manager has no card of their
 * own: the ensemble's Niezbędnik is Biuro's, the photo is in Ustawienia.
 */
export const MANAGER_EXTRA_PLACES: readonly ShellPlace[] = [
  PLACE.home,
  PLACE.projects,
  PLACE.materials,
];

export const SINGER_EXTRA_PLACES: readonly ShellPlace[] = [
  { ...PLACE.home, labelKey: t("dashboard.layout.links.artist_dashboard") },
  PLACE.materials,
];

/**
 * The copy desk, for any account that may edit the site's copy. It is a
 * capability, not a role (`canEditSiteCopy`), so it is added to either role's
 * rooms rather than written into them: last in Biuro, or as a Biuro of its own
 * for an account that has none.
 */
export const withCopyDesk = (rooms: readonly ShellRoom[]): readonly ShellRoom[] => {
  const office = rooms.find((room) => room.id === "office");
  if (office) {
    return rooms.map((room) =>
      room === office
        ? { ...room, places: [...room.places, PLACE.copyDesk], owns: [...room.owns, COPY_DESK_PATH] }
        : room,
    );
  }
  return [
    roomFrom("office", "register", t("dashboard.shell.rooms.office"), PenLine, [PLACE.copyDesk]),
    ...rooms,
  ];
};

/**
 * The phone's bottom bar, the back of the cover: at most four words. Biuro is
 * desk work, so on a phone it waits at the foot of the shelf slip with every
 * other room the bar does not hold.
 */
export const MANAGER_BACK_ROOMS: readonly ShellRoomId[] = ["calendar", "messages", "ensemble", "library"];
export const SINGER_BACK_ROOMS: readonly ShellRoomId[] = ["calendar", "messages", "my-card"];

/** True when `pathname` lies inside `prefix` (the prefix itself, or below it). */
export const isUnderPath = (pathname: string, prefix: string): boolean =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

/** The room `pathname` stands in, if any. The longest claim wins. */
export const roomOfPath = (
  rooms: readonly ShellRoom[],
  pathname: string,
): ShellRoom | undefined => {
  let found: ShellRoom | undefined;
  let length = 0;
  for (const room of rooms) {
    for (const prefix of room.owns) {
      if (prefix.length > length && isUnderPath(pathname, prefix)) {
        found = room;
        length = prefix.length;
      }
    }
  }
  return found;
};
