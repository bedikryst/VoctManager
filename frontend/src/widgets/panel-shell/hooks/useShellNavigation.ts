/**
 * @file useShellNavigation.ts
 * @description The account's places as the shell reads them: the rooms on the
 * cover, the four the phone's bottom bar holds and the rest that wait in its
 * shelf slip, every place the palette may offer, and the person's name, role
 * and avatar for the avatar menu. One reading of `dashboard.config.tsx` for the
 * cover and the palette, so the two never disagree about where a place is.
 * @module widgets/panel-shell/hooks/useShellNavigation
 */

import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import {
  MANAGER_BACK_ROOMS,
  MANAGER_EXTRA_PLACES,
  MANAGER_ROOMS,
  SINGER_BACK_ROOMS,
  SINGER_EXTRA_PLACES,
  SINGER_ROOMS,
  withCopyDesk,
  type ShellPlace,
  type ShellRoom,
} from "@/shared/config/navigation/dashboard.config";
import { canEditSiteCopy, isCrew, isManager } from "@/shared/auth/rbac";
import type { AuthUser } from "@/shared/auth/auth.types";
import { artistRoleLabel } from "@/shared/lib/voiceTypes";
import type { VoiceType } from "@/shared/types";

/** A place the palette offers, with the room it stands in when it has one. */
export interface ShellSearchPlace {
  readonly place: ShellPlace;
  readonly room: ShellRoom | null;
}

export const useShellNavigation = (user: AuthUser | null) => {
  const { t } = useTranslation();
  const isManagerUser = isManager(user);
  const isCopyEditor = canEditSiteCopy(user);

  const rooms = useMemo(() => {
    const roleRooms = isManagerUser ? MANAGER_ROOMS : SINGER_ROOMS;
    return isCopyEditor ? withCopyDesk(roleRooms) : roleRooms;
  }, [isManagerUser, isCopyEditor]);

  const { backRooms, slipRooms } = useMemo(() => {
    const backIds = isManagerUser ? MANAGER_BACK_ROOMS : SINGER_BACK_ROOMS;
    const byId = new Map(rooms.map((room) => [room.id, room]));
    const back = backIds.flatMap((id) => byId.get(id) ?? []);
    return {
      backRooms: back,
      slipRooms: rooms.filter((room) => !backIds.includes(room.id)),
    };
  }, [isManagerUser, rooms]);

  const searchPlaces = useMemo((): readonly ShellSearchPlace[] => {
    const seen = new Set<string>();
    const entries: ShellSearchPlace[] = [];
    const add = (place: ShellPlace, room: ShellRoom | null): void => {
      if (seen.has(place.to)) return;
      seen.add(place.to);
      entries.push({ place, room });
    };
    for (const room of rooms) for (const place of room.places) add(place, room);
    for (const place of isManagerUser ? MANAGER_EXTRA_PLACES : SINGER_EXTRA_PLACES) add(place, null);
    return entries;
  }, [isManagerUser, rooms]);

  const userFullName = useMemo(() => {
    if (!user) return t("dashboard.layout.roles.guest", "Guest");
    return [user.first_name, user.last_name].filter(Boolean).join(" ");
  }, [user, t]);

  const roleLabel = useMemo(() => {
    if (isManagerUser) return t("dashboard.layout.roles.admin");
    if (isCrew(user)) return t("dashboard.layout.roles.crew");
    // The word the identity card and the welcome print after the name: the
    // voice for a singer, the instrument for a player.
    const voiceKey = user?.voice_type;
    const translatedVoice = voiceKey
      ? artistRoleLabel(t, voiceKey as VoiceType, user?.instrument)
      : null;
    return translatedVoice || user?.voice_type_display || t("dashboard.layout.roles.artist");
  }, [user, isManagerUser, t]);

  return {
    rooms,
    backRooms,
    slipRooms,
    searchPlaces,
    userFullName,
    roleLabel,
    avatarUrl: user?.profile?.avatar_thumb_url ?? null,
    isManagerUser,
    t,
  };
};
