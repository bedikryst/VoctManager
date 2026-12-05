/**
 * @file ViewerClefProvider.tsx
 * @description Gives every engraved stave the signed-in viewer's own clef: a singer's section,
 * or a two-stave system for anyone without one.
 * @module app/providers/ViewerClefProvider
 */

import React from "react";

import { clefForVoiceType, ViewerClefContext } from "@/shared/ui/engraving/EngravedSign";

import { useAuth } from "./AuthProvider";

export function ViewerClefProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { user } = useAuth();
  return (
    <ViewerClefContext.Provider value={clefForVoiceType(user?.voice_type)}>
      {children}
    </ViewerClefContext.Provider>
  );
}
