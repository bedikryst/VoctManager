/**
 * @file CastRow.tsx
 * @description One seat of a project's cast on Obsada, as a `RecordRow`: the
 * row opens the member's dossier. It leads with the avatar, a monogram on the
 * section's tint; under the name, the voice only where it differs from the
 * section the row stands in ("Mezzosopran" among the altos, "Baryton" among
 * the basses), a player's instrument, and `prowadzi sekcję` for a section's
 * leader, in graphite: a fact, not an exception, so neither a chip nor a glyph
 * (a star already means BIS in the same project's Program). In the list's
 * columns the tessitura as a bar on the roster's pitch axis (in a wide row) and in
 * pitch names (`Skala`), and the seat in the line-up (`Linia`), empty while
 * the divisi fill reads the line off the voice; while nobody in the cast has
 * a seat, the page leaves that column out (`CAST_COLUMNS_UNSEATED`).
 *
 * Flags speak only for an exception: an answer still owed once the project is
 * published (`Czeka`), why the app cannot reach the member (`Bez e-maila`,
 * `Bez aktywacji`: each asks a different act) and, on a trip, a member who
 * joins at the venue. A decline needs no flag: declines stand only under their
 * own filter.
 *
 * The seat, the leader, the trip and the removal are the row's `⋯`; a
 * declined seat offers to ask again. `SortableCastRow` puts the grip first:
 * standing beside a row that still opens on a fine pointer, in the ordering
 * mode under a finger. Its arrows move the row one place within its run.
 * @module features/projects/components/CastRow
 */

import React, { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Armchair, Flag, MailX, MapPinHouse, MoreHorizontal, Send, Trash2 } from "lucide-react";

import { sectionPresentationOf, type SectionKey } from "@/features/artists/constants/voiceSections";
import { TessituraBar, TessituraNames } from "@/features/artists/components/Tessitura";
import { usePitchNotation } from "@/features/artists/hooks/usePitchNotation";
import { rowRanges } from "@/features/artists/lib/vocalRangeProposal";
import { artistRoleLabel, isInstrumentalist, isSingingVoiceType } from "@/shared/lib/voiceTypes";
import { cn } from "@/shared/lib/utils";
import { Avatar } from "@/shared/ui/composites/Avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import {
  RecordRow,
  recordActionClass,
  type RecordColumn,
  type RecordRowArrange,
} from "@/shared/ui/composites/RecordList";
import { fixedRecordArrange, useRecordArrange } from "@/shared/ui/composites/RecordArrange";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Button } from "@/shared/ui/primitives/Button";

import type { CastEntry } from "../hooks/useProjectCast";

/**
 * Obsada's columns, in `CastRow`'s `meta` order, as the roster's: the
 * tessitura on the pitch axis (a section's head names the axis), then in pitch
 * names, which stand on a phone too, then the seat. The axis stands in a row
 * of 64 rem, where the grip, the avatar, the names, the seat and the menu
 * still leave the name its 14 rem: the sections flow into columns narrower
 * than that, and there the pitch names carry the range alone.
 */
export const CAST_COLUMNS: readonly RecordColumn[] = [
  { width: "axis", from: "5xl" },
  { width: "xl", align: "start", compact: "stack" },
  { width: "lg", align: "start" },
];

/** While nobody in the cast has a seat, the seat's column would be empty from top to bottom. */
export const CAST_COLUMNS_UNSEATED: readonly RecordColumn[] = CAST_COLUMNS.slice(0, 2);

/** The voice that heads each section, so the row names only a voice that differs from it. */
const SECTION_HEAD: Readonly<Record<SectionKey, string>> = { S: "SOP", A: "ALT", T: "TEN", B: "BAS" };

export interface CastRowActs {
  readonly onOpen?: () => void;
  readonly onSeat: () => void;
  readonly onToggleLeader: () => void;
  /** Absent while the plan has no point for the travelling party only: the mark would change nothing. */
  readonly onToggleOnSite?: () => void;
  readonly onReinvite: () => void;
  readonly onRemove: () => void;
}

interface CastRowProps {
  readonly entry: CastEntry;
  /** An answer is owed: the project is published. */
  readonly showAnswerState: boolean;
  readonly seatLabel: string | null;
  readonly isBusy: boolean;
  readonly acts: CastRowActs;
  readonly arrange?: RecordRowArrange;
}

const bylineOf = (entry: CastEntry, role: string): string | null => {
  if (!entry.voiceType) return entry.voiceLabel || null;
  if (entry.group !== "outside" && SECTION_HEAD[entry.group] === entry.voiceType) return null;
  return role || entry.voiceLabel || null;
};

export const CastRow = ({
  entry,
  showAnswerState,
  seatLabel,
  isBusy,
  acts,
  arrange,
}: CastRowProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const notation = usePitchNotation();
  // A dialog opens once the menu has handed focus back to its trigger, so the
  // dialog returns focus there when it closes.
  const chosen = useRef<(() => void) | null>(null);

  const { artist } = entry;
  const accent = entry.group === "outside" ? undefined : sectionPresentationOf(entry.group).accent;
  const isDeclined = entry.status === "DEC";
  const sings = isSingingVoiceType(entry.voiceType);
  const takesSeat = !isInstrumentalist(entry.voiceType) && entry.voiceType !== "DIR";
  const name = entry.displayName;

  const reach =
    isDeclined || entry.outOfReach === null
      ? null
      : entry.outOfReach === "no_email"
        ? {
            label: t("projects.cast.reach.no_email", "Bez e-maila"),
            title: t(
              "projects.cast.reach.no_email_title",
              "Dodano bez adresu e-mail: nie dostaje niczego z aplikacji. Zmiany trzeba przekazać osobiście.",
            ),
          }
        : {
            label: t("projects.cast.reach.not_activated", "Bez aktywacji"),
            title: t(
              "projects.cast.reach.not_activated_title",
              "Konto nieaktywowane: nie dostaje powiadomień, dopóki go nie aktywuje. Zmiany trzeba przekazać osobiście albo wysłać zaproszenie ponownie z karty tej osoby.",
            ),
          };
  const isAwaiting = showAnswerState && entry.status === "INV";
  const leads = !isDeclined && entry.isSectionLeader;
  const joinsOnSite = !isDeclined && acts.onToggleOnSite !== undefined && entry.joinsOnSite;

  const flags =
    isAwaiting || reach || joinsOnSite ? (
      <>
        {isAwaiting && <Badge variant="neutral">{t("projects.cast.card.pending", "Czeka")}</Badge>}
        {reach && (
          <Badge variant="ink" title={reach.title} icon={<MailX size={10} aria-hidden="true" />}>
            {reach.label}
          </Badge>
        )}
        {joinsOnSite && (
          <Badge variant="neutral" icon={<MapPinHouse size={10} aria-hidden="true" />}>
            {t("projects.cast.card.on_site", "Dołącza na miejscu")}
          </Badge>
        )}
      </>
    ) : null;

  const { assessed, proposed } = artist ? rowRanges(artist) : { assessed: null, proposed: null };
  const axis =
    sings && accent ? <TessituraBar assessed={assessed} proposed={proposed} accent={accent} /> : null;
  const tessitura =
    sings || assessed || proposed ? (
      <TessituraNames assessed={assessed} proposed={proposed} notation={notation} />
    ) : null;

  const choose = (act: () => void) => () => {
    chosen.current = act;
  };

  return (
    <RecordRow
      open={acts.onOpen ? { onOpen: acts.onOpen } : undefined}
      title={name}
      voice="name"
      leading={<Avatar src={artist?.avatar_thumb_url} name={name} size="row" accent={accent} />}
      flags={flags}
      // The leader's words lead the byline, so a phone's cut takes the voice,
      // not them; after them the voice runs on in lower case ("prowadzi
      // sekcję, mezzosopran").
      facts={
        leads
          ? [
              t("projects.cast.card.leader", "prowadzi sekcję"),
              bylineOf(entry, artistRoleLabel(t, entry.voiceType, entry.instrument))?.toLocaleLowerCase(i18n.language),
            ]
          : [bylineOf(entry, artistRoleLabel(t, entry.voiceType, entry.instrument))]
      }
      factsTone="graphite"
      meta={[axis, tessitura, seatLabel]}
      arrange={arrange}
      actions={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="icon"
              size="icon"
              className={cn(recordActionClass, isBusy && "opacity-50")}
              disabled={isBusy}
              aria-label={t("projects.cast.row.menu_aria", "Więcej: {{name}}", { name })}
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
            {isDeclined ? (
              <DropdownMenuItem icon={<Send size={16} />} onSelect={acts.onReinvite}>
                {t("projects.cast.row.reinvite", "Zaproś ponownie")}
              </DropdownMenuItem>
            ) : (
              <>
                {takesSeat && (
                  <DropdownMenuItem
                    icon={<Armchair size={16} />}
                    description={seatLabel ?? t("projects.cast.seat.from_voice", "z typu głosu")}
                    onSelect={choose(acts.onSeat)}
                  >
                    {t("projects.cast.row.seat", "Miejsce w składzie…")}
                  </DropdownMenuItem>
                )}
                {takesSeat && (
                  <DropdownMenuItem
                    icon={<Flag size={16} />}
                    onSelect={acts.onToggleLeader}
                  >
                    {entry.isSectionLeader
                      ? t("projects.cast.row.leader_off", "Cofnij prowadzenie sekcji")
                      : t("projects.cast.row.leader_on", "Powierz prowadzenie sekcji")}
                  </DropdownMenuItem>
                )}
                {acts.onToggleOnSite && (
                  <DropdownMenuItem icon={<MapPinHouse size={16} />} onSelect={acts.onToggleOnSite}>
                    {entry.joinsOnSite
                      ? t("projects.cast.row.travels", "Jedzie z grupą")
                      : t("projects.cast.row.on_site", "Dołącza na miejscu")}
                  </DropdownMenuItem>
                )}
              </>
            )}
            <DropdownMenuItem destructive icon={<Trash2 size={16} />} onSelect={acts.onRemove}>
              {t("projects.cast.row.remove", "Usuń z obsady")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    />
  );
};

/**
 * A row of an ordered list that cannot move (alone in its run): no grip, but
 * the grip's width, so the avatars of a section stand on one line.
 */
export const FixedCastRow = (
  props: Omit<CastRowProps, "arrange"> & { readonly scope: "mode" | "grip" },
): React.JSX.Element => {
  const { scope, ...rowProps } = props;
  return <CastRow {...rowProps} arrange={fixedRecordArrange(scope)} />;
};

interface SortableCastRowProps extends Omit<CastRowProps, "arrange"> {
  readonly scope: "mode" | "grip";
  /** Moves the row one place within its run: -1 up, 1 down; a step past the run's edge does nothing. */
  readonly onStep: (delta: -1 | 1) => void;
}

/** A cast row with its grip, the row's one drag surface; its arrows move the row a place at a time. */
export const SortableCastRow = ({ scope, onStep, ...props }: SortableCastRowProps): React.JSX.Element => {
  const { t } = useTranslation();
  const arrange = useRecordArrange({
    id: props.entry.participationId,
    scope,
    onStep,
    label: t("projects.cast.order.drag_aria", "Przeciągnij, aby zmienić kolejność: {{name}}", {
      name: props.entry.displayName,
    }),
  });
  return <CastRow {...props} arrange={arrange} />;
};
