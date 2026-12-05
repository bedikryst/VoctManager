/**
 * @file VocalRangeSettingsRow.tsx
 * @description The way back to the vocal-range screen: a section of Profil
 * stating the proposal as last sent and when, and one ink word that reopens
 * the screen with those values. An account with no singing voice, such as the
 * developer's or the conductor's, opens the trial run instead. A player never
 * sees the row: a voice range is not theirs to give, and a trial run would only
 * read as a question addressed to them. The row exists only while the rollout
 * flag covers the account.
 * @module features/vocal-range/components/VocalRangeSettingsRow
 */

import React, { useState } from "react";
import { useTranslation } from "react-i18next";

import { useAuth } from "@/app/providers/AuthProvider";
import { singingVoiceOf } from "@/features/artists/constants/voices";
import { usePitchNotation } from "@/features/artists/hooks/usePitchNotation";
import { draftFromProposal } from "@/shared/lib/music/rangeDraft";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { isInstrumentalist } from "@/shared/lib/voiceTypes";
import type { VoiceType } from "@/shared/types";
import { FormSection } from "@/shared/ui/composites/FormSection";
import { VocalRangeText } from "@/shared/ui/instruments/PitchName";
import { Text } from "@/shared/ui/primitives/typography";

import { VocalRangeScreen } from "./VocalRangeScreen";

export const VocalRangeSettingsRow = (): React.JSX.Element | null => {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const notation = usePitchNotation();

  if (user?.profile?.vocal_range_prompt_enabled !== true) return null;
  if (isInstrumentalist(user.voice_type as VoiceType)) return null;

  const isTrial = singingVoiceOf(user.voice_type) === null;
  const proposal = isTrial ? null : user.vocal_range_proposal;
  const proposedAt = proposal?.proposed_at ?? null;

  const summary =
    proposal && proposedAt ? (
      <>
        <VocalRangeText
          range={draftFromProposal(proposal)}
          notation={notation}
        />
        {", "}
        {formatLocalizedDate(
          proposedAt,
          { day: "numeric", month: "numeric", year: "numeric" },
          i18n.language,
          user.profile?.timezone,
        )}
      </>
    ) : isTrial ? (
      t("vocal_range.trial.notice", "Tryb próbny: nic nie zostanie zapisane")
    ) : (
      t("vocal_range.settings_row.empty", "Jeszcze nie podano")
    );

  const act = isTrial
    ? t("vocal_range.settings_row.try", "Wypróbuj")
    : proposal
      ? t("vocal_range.settings_row.change", "Zmień")
      : t("vocal_range.settings_row.give", "Podaj skalę");

  return (
    <>
      <FormSection heading={t("vocal_range.settings_row.title", "Moja skala głosu")}>
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <Text as="p" color={proposal ? "default" : "muted"}>
            {summary}
          </Text>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="rounded-chip text-ethereal-ink underline decoration-hairline-strong underline-offset-4 outline-none transition-colors hover:decoration-ethereal-ink focus-ring"
          >
            <Text as="span" size="sm" weight="medium" color="inherit">
              {act}
            </Text>
          </button>
        </div>
      </FormSection>
      <VocalRangeScreen open={open} mode="revisit" onClose={() => setOpen(false)} />
    </>
  );
};
