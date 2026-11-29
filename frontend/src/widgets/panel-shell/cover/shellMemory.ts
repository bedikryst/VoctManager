/**
 * @file shellMemory.ts
 * @description The last address inside each shelf tab and each room, for this
 * browser tab. Switching to a project or a room returns to the page left there,
 * as the project list remembers its own filters (`projectListPath`).
 * @module widgets/panel-shell/cover/shellMemory
 */

const PREFIX = "voct.shell.";

export const rememberShellPlace = (key: string, address: string): void => {
  try {
    window.sessionStorage.setItem(PREFIX + key, address);
  } catch {
    // Storage refused (a private window's quota): the place opens at its entry.
  }
};

export const recallShellPlace = (key: string): string | null => {
  try {
    return window.sessionStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
};

export const projectMemoryKey = (projectId: string): string => `project.${projectId}`;
export const roomMemoryKey = (roomId: string): string => `room.${roomId}`;
