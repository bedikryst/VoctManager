/**
 * @file ArtistRow.tsx
 * @description One member of the roster, as a `RecordRow`: the row opens the
 * dossier. It leads with the avatar, a monogram on the section's tint. The
 * name in the sans voice; under it, the voice or role ("Bas", "Dyrygent")
 * and, while an invitation waits, when it went out. To the right, in the
 * columns the roster declares (`ARTIST_COLUMNS`), a singer's tessitura as a
 * bar on the shared pitch axis and in pitch names (`Tessitura`). On a phone
 * the axis goes and the names stay; the axis also waits for a row wide enough
 * to leave the name room beside it. In a row of 72 rem the axis is drawn
 * larger and the phone number stands last.
 *
 * Flags speak only for a member who needs a hand: an invitation unanswered or
 * expired, an address never given, a detached account. "Asystent" is the one
 * flag that is a role, not a problem: it is why the manager looks for that
 * row. A healthy member carries none. A member no device can push to is the
 * resting case of most of the ensemble, so the row does not mark it; the
 * census chip counts them and the dossier says it.
 *
 * The range is the conductor's. Where the singer's own proposal disagrees with
 * it, or stands alone before any assessment, the proposal is drawn as theirs
 * (`Tessitura`), so a disagreement is visible from the list. Sight-reading is
 * the dossier's, and the list's order within a section can follow it.
 *
 * Every row has the same one menu, so the columns stand under each other. In
 * selection mode the row is one toggle (`RecordRow`'s `row` scope) and the
 * menu steps aside.
 * @module features/artists/components/ArtistRow
 */

import React, { useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Archive, ArchiveRestore, Eye, MessageSquare, MoreHorizontal, Pencil, Send } from "lucide-react";

import type { Artist } from "@/shared/types";
import { artistRoleLabel, isSingingVoiceType } from "@/shared/lib/voiceTypes";
import { formatLocalizedDateTime } from "@/shared/lib/time/intl";
import { Avatar } from "@/shared/ui/composites/Avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { RecordRow, recordActionClass, type RecordColumn } from "@/shared/ui/composites/RecordList";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Button } from "@/shared/ui/primitives/Button";
import { getSectionPresentation } from "../constants/voiceSections";
import { usePitchNotation } from "../hooks/usePitchNotation";
import {
  canReceiveMessages,
  isAwaitingActivation,
  isDetached,
  isWithoutEmail,
} from "../lib/accountState";
import { rowRanges } from "../lib/vocalRangeProposal";
import { TessituraBar, TessituraNames } from "./Tessitura";

/**
 * The roster's columns, in `ArtistRow`'s `meta` order: the pitch axis, in a
 * row of 48 rem, where the avatar, the names and the menu still leave the name
 * its room; then the range in pitch names, which stands in the right column on
 * a phone; then, in a row of 72 rem, the phone number. The sections flow into
 * columns (`RecordRuns`), so on a wide screen a column, not the page, decides.
 * A section's head draws the axis's names in the first (`RecordGroup`).
 */
export const ARTIST_COLUMNS: readonly RecordColumn[] = [
  { width: "axis", from: "3xl" },
  { width: "xl", align: "start", compact: "stack" },
  { width: "2xl", align: "start", from: "6xl" },
];

interface ArtistRowProps {
  readonly artist: Artist;
  readonly onOpen: (artist: Artist) => void;
  readonly onMessage: (artist: Artist) => void;
  readonly onEdit: (artist: Artist) => void;
  readonly onToggleStatus: (id: string, willBeActive: boolean) => void;
  readonly onResendActivation: (artist: Artist) => void;
  readonly isResending?: boolean;
  /** The list is in selection mode: a tap toggles the member instead of opening them. */
  readonly selectionMode?: boolean;
  readonly selected?: boolean;
  readonly onToggleSelect?: (id: string) => void;
}

export const ArtistRow = React.memo(
  ({
    artist,
    onOpen,
    onMessage,
    onEdit,
    onToggleStatus,
    onResendActivation,
    isResending = false,
    selectionMode = false,
    selected = false,
    onToggleSelect,
  }: ArtistRowProps): React.JSX.Element => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const notation = usePitchNotation();
    // The act a menu item chose, run once the menu has handed focus back to
    // its trigger, so the dialog or panel it opens returns focus there.
    const chosen = useRef<(() => void) | null>(null);

    const fullName = `${artist.first_name} ${artist.last_name}`;
    const isActive = artist.is_active;
    const hasAccount = Boolean(artist.user);
    const accountPending = isAwaitingActivation(artist);
    const linkExpired = accountPending && artist.activation_link_expired === true;
    const withoutEmail = isWithoutEmail(artist);
    const detached = isDetached(artist);
    const section = getSectionPresentation(artist.voice_type);
    const sings = isSingingVoiceType(artist.voice_type);

    const voiceLabel = artist.voice_type
      ? artistRoleLabel(t, artist.voice_type, artist.instrument)
      : artist.voice_type_display || null;
    const inviteSent =
      accountPending && artist.activation_email_sent_at
        ? t("artists.row.invite_sent", "zaproszenie wysłane {{when}}", {
            when: formatLocalizedDateTime(artist.activation_email_sent_at, {
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
            }),
          })
        : null;

    const flags =
      accountPending || withoutEmail || detached || (isActive && artist.is_project_leader) ? (
        <>
          {accountPending && (
            <Badge variant={linkExpired ? "danger" : "ink"}>
              {linkExpired
                ? t("artists.card.link_expired", "Link wygasł")
                : t("artists.card.pending_activation", "Nie aktywowano")}
            </Badge>
          )}
          {withoutEmail && (
            <Badge
              variant="neutral"
              title={t(
                "artists.card.no_email_title",
                "Dodano bez adresu e-mail. Ta osoba nie ma dostępu do aplikacji i nie dostaje powiadomień, więc wszystko trzeba jej przekazywać osobiście.",
              )}
            >
              {t("artists.card.no_email", "Bez e-maila")}
            </Badge>
          )}
          {detached && (
            <Badge variant="danger">
              {t("artists.card.detached_account", "Konto odłączone")}
            </Badge>
          )}
          {isActive && artist.is_project_leader && (
            <Badge variant="neutral">
              {t("projects.delegates.badge", "Asystent")}
            </Badge>
          )}
        </>
      ) : null;

    const { assessed, proposed } = rowRanges(artist);
    const axis =
      sings && section ? (
        <TessituraBar assessed={assessed} proposed={proposed} accent={section.accent} />
      ) : null;
    const names =
      sings || assessed || proposed ? (
        <TessituraNames assessed={assessed} proposed={proposed} notation={notation} />
      ) : null;

    const choose = (act: () => void) => () => {
      chosen.current = act;
    };

    return (
      <RecordRow
        open={{ onOpen: () => onOpen(artist) }}
        title={fullName}
        voice="name"
        leading={
          <Avatar
            src={artist.avatar_thumb_url}
            name={fullName}
            size="row"
            accent={section?.accent}
          />
        }
        flags={flags}
        facts={[voiceLabel, inviteSent]}
        meta={[axis, names, artist.phone_number || null]}
        select={
          selectionMode
            ? {
                scope: "row",
                checked: selected,
                label: t("artists.bulk.select_aria", {
                  defaultValue: "Zaznacz: {{name}}",
                  name: fullName,
                }),
                onChange: () => onToggleSelect?.(artist.id),
              }
            : undefined
        }
        actions={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="icon"
                size="icon"
                className={recordActionClass}
                aria-label={t("artists.row.menu_aria", "Więcej: {{name}}", { name: fullName })}
              >
                <MoreHorizontal size={16} aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              onCloseAutoFocus={() => {
                const act = chosen.current;
                chosen.current = null;
                act?.();
              }}
            >
              {canReceiveMessages(artist) && (
                <DropdownMenuItem
                  icon={<MessageSquare size={16} />}
                  onSelect={choose(() => onMessage(artist))}
                >
                  {t("artists.row.message", "Napisz wiadomość")}
                </DropdownMenuItem>
              )}
              {isActive && hasAccount && (
                <DropdownMenuItem
                  icon={<Eye size={16} />}
                  onSelect={choose(() => navigate(`/panel/artists/${artist.id}/preview`))}
                >
                  {t("artists.row.preview", "Zobacz, co widzi ta osoba")}
                </DropdownMenuItem>
              )}
              {accountPending && (
                <DropdownMenuItem
                  icon={<Send size={16} />}
                  disabled={isResending}
                  onSelect={() => onResendActivation(artist)}
                >
                  {t("artists.row.resend", "Wyślij zaproszenie ponownie")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem icon={<Pencil size={16} />} onSelect={choose(() => onEdit(artist))}>
                {t("artists.row.edit", "Edytuj")}
              </DropdownMenuItem>
              {isActive ? (
                <DropdownMenuItem
                  destructive
                  icon={<Archive size={16} />}
                  onSelect={choose(() => onToggleStatus(artist.id, false))}
                >
                  {t("artists.row.archive", "Archiwizuj")}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  icon={<ArchiveRestore size={16} />}
                  onSelect={choose(() => onToggleStatus(artist.id, true))}
                >
                  {t("artists.row.restore", "Przywróć")}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />
    );
  },
);

ArtistRow.displayName = "ArtistRow";
