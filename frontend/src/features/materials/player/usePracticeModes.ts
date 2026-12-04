/**
 * @file usePracticeModes.ts
 * @description The practice modes as a reader names them, for the console
 * (`VoiceMixerPanel`) and the stand's remote (`RehearsalSection`): short
 * labels that fit a third of a phone's track (`Cały chór · Tylko ja · Beze
 * mnie`), each short one described by its full name. The two modes built on
 * the reader's own line stay in place, disabled with their reason, when the
 * piece's recordings hold no such line.
 * @module features/materials/player/usePracticeModes
 */
import { useTranslation } from "react-i18next";

import type { SegmentedTabItem } from "@/shared/ui/composites/SegmentedTabs";
import type { PracticePreset } from "./practicePlayerEngine";

export const usePracticeModes = (hasMine: boolean): readonly SegmentedTabItem<PracticePreset>[] => {
  const { t } = useTranslation();
  const needsMine = hasMine
    ? undefined
    : t("materials.player.preset_needs_my_voice", "Brak Twojej partii w nagraniach tego utworu.");
  return [
    { id: "blend", label: t("materials.player.preset_blend", "Cały chór") },
    {
      id: "solo-mine",
      label: t("materials.player.mode_solo_mine", "Tylko ja"),
      description: t("materials.player.preset_solo_mine", "Tylko mój głos"),
      disabledReason: needsMine,
    },
    {
      id: "minus-mine",
      label: t("materials.player.mode_minus_mine", "Beze mnie"),
      description: t("materials.player.preset_minus_mine", "Bez mojego głosu"),
      disabledReason: needsMine,
    },
  ];
};
