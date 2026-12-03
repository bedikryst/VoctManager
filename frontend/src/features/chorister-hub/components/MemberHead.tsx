/**
 * @file MemberHead.tsx
 * @description The head of a member's Moja karta, a record's head like a
 * piece's: the monogram on the section's tint, the name in Cormorant, and one
 * line of facts ("Alt, w zespole od 2026"). No card around it and no figures:
 * a count of concerts is not what the page is for.
 *
 * The monogram opens the photo editor. A pointer finds that by hover; a finger
 * has no hover, so on touch a small camera badge sits on the ring. Inside an
 * artist preview the head shows the previewed member and opens nothing.
 *
 * A user with no artist record (a manager, a conductor) gets the curator's
 * head: the name and what the page lets them do.
 * @module features/chorister-hub/components/MemberHead
 */
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera } from "lucide-react";

import { useAuth } from "@/app/providers/AuthProvider";
import { useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { Avatar } from "@/shared/ui/composites/Avatar";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import { getSectionPresentation } from "@/features/artists/constants/voiceSections";
import { AvatarEditorModal } from "@/features/settings/components/AvatarEditorModal";
import { useArtistMetrics, useMyEnsemble } from "../api/chorister-hub.queries";

export const MemberHead = (): React.JSX.Element => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { isPreview, artist: previewArtist } = useArtistPreview();
  const { data: ensemble } = useMyEnsemble();
  const { data: metrics } = useArtistMetrics();
  const [editorOpen, setEditorOpen] = useState(false);

  // The figures already describe the previewed member (the server resolved them
  // from `?artist=`), so the face and the name follow: the manager's identity on
  // top of somebody else's history is the one lie a preview must never tell.
  const fullName = isPreview
    ? (previewArtist?.fullName ?? "")
    : [user?.first_name, user?.last_name].filter(Boolean).join(" ").trim();
  const avatarUrl = isPreview
    ? (previewArtist?.avatarUrl ?? null)
    : (user?.profile?.avatar_url ?? user?.profile?.avatar_thumb_url ?? null);
  const displayName = isPreview ? fullName : fullName || user?.username || user?.email || "";

  if (!ensemble.me.is_linked) {
    return (
      <header className="flex items-center gap-4">
        <Avatar src={avatarUrl} name={displayName} size="lg" />
        <div className="min-w-0">
          <Heading as="h1" size="page" className="tracking-tight">
            {displayName}
          </Heading>
          <Text size="sm" color="muted" className="mt-1 block">
            {t(
              "chorister_hub.card.curator_hint",
              "Zarządzasz bazą wiedzy i widzisz pełny skład zespołu.",
            )}
          </Text>
        </div>
      </header>
    );
  }

  const voiceLabel =
    ensemble.me.voice_type_display ??
    (isPreview ? previewArtist?.voiceLabel : user?.voice_type_display) ??
    null;
  // The voice the member sings in their concerts names the section when the
  // session cannot (a preview carries only the voice's label).
  const sungLine = ensemble.concerts
    .flatMap((concert) => concert.pieces)
    .flatMap((piece) => piece.sections)
    .find((section) => section.is_mine)?.voice_line;
  const accent = getSectionPresentation(
    isPreview ? sungLine : (user?.voice_type ?? sungLine),
  )?.accent;

  const facts = [
    voiceLabel,
    metrics.first_project_year
      ? t("chorister_hub.card.in_ensemble_since", "w zespole od {{year}}", {
          year: metrics.first_project_year,
        })
      : null,
    ensemble.me.is_active ? null : t("chorister_hub.card.inactive", "poza składem"),
  ].filter(Boolean);

  const monogram = <Avatar src={avatarUrl} name={displayName} size="lg" accent={accent} />;

  return (
    <header className="flex items-center gap-4">
      {isPreview ? (
        monogram
      ) : (
        <button
          type="button"
          onClick={() => setEditorOpen(true)}
          aria-label={t("settings.avatar.edit_aria", "Zmień zdjęcie profilowe")}
          className="group relative shrink-0 rounded-full focus-ring"
        >
          {monogram}
          <span
            aria-hidden="true"
            className="absolute -bottom-0.5 -right-0.5 hidden h-6 w-6 items-center justify-center rounded-full border border-hairline-strong bg-ethereal-alabaster text-ethereal-graphite shadow-folio group-hover:flex pointer-coarse:flex"
          >
            <Camera size={12} />
          </span>
        </button>
      )}
      <div className="min-w-0">
        <Heading as="h1" size="page" className="tracking-tight">
          {displayName}
        </Heading>
        {facts.length > 0 && (
          <Text size="sm" color="muted" className="mt-1 block">
            {facts.join(", ")}
          </Text>
        )}
      </div>

      {!isPreview && (
        <AvatarEditorModal
          isOpen={editorOpen}
          onClose={() => setEditorOpen(false)}
          hasAvatar={Boolean(user?.profile?.avatar_url)}
        />
      )}
    </header>
  );
};
