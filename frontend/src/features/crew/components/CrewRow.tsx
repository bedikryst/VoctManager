/**
 * @file CrewRow.tsx
 * @description One collaborator, as a `RecordRow`: the row opens the editor
 * panel. The specialty's icon leads in graphite, a category in the canon's
 * sense and never a hue; under the name, the specialty and the company as a
 * byline. "Inne" names no specialty, so the byline leaves it out and the
 * company stands alone.
 *
 * Contact is why this list is opened, so it sits in the row's one menu, with
 * the number or the address under each act, rather than leaving the row:
 * "Zadzwoń" and "Napisz e-mail" where there is something to dial or write to,
 * then "Usuń".
 *
 * The same row stands in a project's Ekipa as a booking (`booking`): the role
 * on this concert leads the byline in place of the specialty, a tentative
 * booking (the default, since crew have no accounts to answer from) carries
 * `Wstępnie` until it is confirmed by hand, and the menu opens with the
 * booking's acts and ends with "Usuń z ekipy" instead of the base's "Usuń".
 *
 * The facts are the list's fact columns (`CREW_COLUMNS`, `CREW_BOOKING_COLUMNS`),
 * stepping out of the byline as the row widens: the company first, then the
 * role or the specialty, then the phone and the address, which the byline
 * never carries (the menu does).
 * @module features/crew/components/CrewRow
 */

import React, { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { BadgeCheck, CircleDashed, Mail, MoreHorizontal, Pencil, Phone, Trash2 } from "lucide-react";

import type { Collaborator } from "@/shared/types";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { RecordRow, recordActionClass, type RecordColumn } from "@/shared/ui/composites/RecordList";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Button } from "@/shared/ui/primitives/Button";

import { getCrewSpecialtyOption } from "../constants/crewSpecialties";

/**
 * The base's fact columns, in `crewFacts`'s order: Specjalność, Firma, Telefon,
 * E-mail. Rungs from what a row with the glyph, a 14 rem name and the menu
 * holds: one column at 36 rem, two at 42, three at 56, four at 64.
 */
export const CREW_COLUMNS: readonly RecordColumn[] = [
  { width: "fact", from: "2xl" },
  { width: "fact", from: "xl" },
  { width: "fact", from: "4xl", compact: "drop" },
  { width: "fact", from: "5xl", compact: "drop" },
];

/**
 * A project's crew: Specjalność, Firma, W projekcie, Telefon, E-mail. The role
 * and the company read in the byline below their rungs; the specialty, which
 * the row's glyph already shows, stands only as a column.
 */
export const CREW_BOOKING_COLUMNS: readonly RecordColumn[] = [
  { width: "fact", from: "4xl", compact: "drop" },
  { width: "fact", from: "xl" },
  { width: "fact", from: "2xl" },
  { width: "fact", from: "5xl", compact: "drop" },
  { width: "fact", from: "6xl", compact: "drop" },
];

/** The heads of `CREW_COLUMNS`, or of `CREW_BOOKING_COLUMNS` for a project's crew. */
export const crewColumnHeads = (t: TFunction, booking = false): readonly string[] => [
  t("crew.columns.specialty", "Specjalność"),
  t("crew.columns.company", "Firma"),
  ...(booking ? [t("crew.columns.role", "W projekcie")] : []),
  t("crew.columns.phone", "Telefon"),
  t("crew.columns.email", "E-mail"),
];

/** A collaborator's facts in the order of `crewColumnHeads`. "Inne" names no specialty. */
export const crewFacts = (
  t: TFunction,
  person: Collaborator,
  role?: string,
): readonly (string | null)[] => {
  const specialty = getCrewSpecialtyOption(t, person.specialty);
  return [
    specialty.value === "OTHER" ? null : specialty.label,
    person.company_name?.trim() || null,
    ...(role === undefined ? [] : [role || null]),
    person.phone_number?.trim() || null,
    person.email?.trim() || null,
  ];
};

/** A collaborator booked on one project. */
export interface CrewRowBooking {
  /** What they do on this concert; empty when nobody wrote it down. */
  readonly role: string;
  readonly confirmed: boolean;
  readonly isBusy: boolean;
  readonly onToggleConfirmed: () => void;
  readonly onEditRole: () => void;
  readonly onRemove: () => void;
}

interface CrewRowProps {
  readonly person: Collaborator;
  readonly onOpen: (person: Collaborator) => void;
  /** The base's own removal: the collaborator leaves the base. Not offered on a booking. */
  readonly onDelete?: (person: Collaborator) => void;
  readonly booking?: CrewRowBooking;
}

const CrewRowComponent = ({ person, onOpen, onDelete, booking }: CrewRowProps): React.JSX.Element => {
  const { t } = useTranslation();
  // An act that opens a dialog runs once the menu has handed focus back to its
  // trigger, so the dialog returns focus there when it closes.
  const chosen = useRef<(() => void) | null>(null);

  const fullName = `${person.first_name} ${person.last_name}`.trim();
  const specialty = getCrewSpecialtyOption(t, person.specialty);
  const SpecialtyIcon = specialty.icon;
  const phone = person.phone_number?.trim() || null;
  const email = person.email?.trim() || null;

  return (
    <RecordRow
      open={{ onOpen: () => onOpen(person) }}
      title={fullName}
      voice="name"
      leading={
        <span className="flex size-9 items-center justify-center text-ethereal-graphite">
          <SpecialtyIcon size={18} strokeWidth={1.75} aria-hidden="true" />
        </span>
      }
      flags={
        booking && !booking.confirmed ? (
          <Badge variant="neutral">{t("projects.crew.row.tentative", "Wstępnie")}</Badge>
        ) : null
      }
      meta={crewFacts(t, person, booking?.role)}
      actions={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="icon"
              size="icon"
              className={recordActionClass}
              disabled={booking?.isBusy}
              aria-label={t("crew.row.menu_aria", "Więcej: {{name}}", { name: fullName })}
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
            {booking && (
              <>
                <DropdownMenuItem
                  icon={booking.confirmed ? <CircleDashed size={16} /> : <BadgeCheck size={16} />}
                  onSelect={booking.onToggleConfirmed}
                >
                  {booking.confirmed
                    ? t("projects.crew.row.unconfirm", "Oznacz jako wstępne")
                    : t("projects.crew.row.confirm", "Potwierdź")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  icon={<Pencil size={16} />}
                  description={booking.role || undefined}
                  onSelect={() => {
                    chosen.current = booking.onEditRole;
                  }}
                >
                  {t("projects.crew.row.role", "Rola…")}
                </DropdownMenuItem>
              </>
            )}
            {phone && (
              <DropdownMenuItem
                icon={<Phone size={16} />}
                description={phone}
                onSelect={() => window.location.assign(`tel:${phone.replace(/\s+/g, "")}`)}
              >
                {t("crew.row.call", "Zadzwoń")}
              </DropdownMenuItem>
            )}
            {email && (
              <DropdownMenuItem
                icon={<Mail size={16} />}
                description={email}
                onSelect={() => window.location.assign(`mailto:${email}`)}
              >
                {t("crew.row.email", "Napisz e-mail")}
              </DropdownMenuItem>
            )}
            {booking ? (
              <DropdownMenuItem destructive icon={<Trash2 size={16} />} onSelect={booking.onRemove}>
                {t("projects.crew.row.remove", "Usuń z ekipy")}
              </DropdownMenuItem>
            ) : (
              onDelete && (
                <DropdownMenuItem
                  destructive
                  icon={<Trash2 size={16} />}
                  onSelect={() => {
                    chosen.current = () => onDelete(person);
                  }}
                >
                  {t("crew.row.delete", "Usuń")}
                </DropdownMenuItem>
              )
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      }
    />
  );
};

export const CrewRow = React.memo(CrewRowComponent);
CrewRow.displayName = "CrewRow";
