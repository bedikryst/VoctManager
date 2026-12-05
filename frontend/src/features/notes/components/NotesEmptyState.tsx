/**
 * @file NotesEmptyState.tsx
 * @description Empty scratchpad. `inline` variant — the rail/sheet already
 * provides the surface, so this must not draw a second one.
 * @module features/notes/components
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { StatePanel } from "@/shared/ui/composites/StatePanel";

export const NotesEmptyState = (): React.JSX.Element => {
  const { t } = useTranslation();

  return (
    <StatePanel
      sign={{ kind: "stave" }}
      title={t("notes.empty.title", "Pusty notatnik")}
      description={t(
        "notes.empty.description",
        "Zapisz coś, o czym nie chcesz zapomnieć — telefon, wiadomość do napisania.",
      )}
      variant="inline"
      align="left"
    />
  );
};
