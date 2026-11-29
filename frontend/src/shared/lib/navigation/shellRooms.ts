/**
 * @file shellRooms.ts
 * @description The account's rooms, handed down by the cover to what inside
 * the sheet needs them: a room's page heads itself with the room's views
 * (`PageHeader room`), and Biuro lays its index from the places it holds. The
 * cover reads `dashboard.config.tsx` once for the account's role and
 * capabilities; nothing under it reads the role again to learn where it is.
 * @module shared/lib/navigation/shellRooms
 */

import { createContext, useContext } from "react";

import type { ShellRoom, ShellRoomId } from "@/shared/config/navigation/dashboard.config";

const ShellRoomsContext = createContext<readonly ShellRoom[]>([]);

export const ShellRoomsProvider = ShellRoomsContext.Provider;

/** The account's room `id`, or null where it has none (a singer's Biblioteka). */
export const useShellRoom = (id: ShellRoomId | null): ShellRoom | null => {
  const rooms = useContext(ShellRoomsContext);
  return id === null ? null : (rooms.find((room) => room.id === id) ?? null);
};
