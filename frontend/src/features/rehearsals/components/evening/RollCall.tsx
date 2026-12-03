/**
 * @file RollCall.tsx
 * @description The evening's Obecność view: everyone the evening summoned,
 * grouped by the canon's sections as "Kto przyjdzie" counts them, each group
 * under a head with the section's dot, its name and its size, which sticks to
 * the top while its rows scroll by. One row per singer is `ArtistRow`, the
 * same control for the manager and a stand-in, at two densities: a scanning
 * list, or large tap targets for a tablet at the music stand. A quick filter
 * ("3 bez wpisu") narrows the list to the gaps, appears only while there are
 * any, and switches itself off once the last gap is filled.
 *
 * A manager may also excuse a singer across a span (`allowSpan`); a stand-in
 * may not, since that is a decision about somebody's standing in the choir,
 * and the server refuses it to a delegation. The bulk fill is the page head's
 * gold, not a button here.
 * @module features/rehearsals/components/evening/RollCall
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { LayoutGrid, List } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { FilterToggle } from "@/shared/ui/composites/FilterTokens";
import { SegmentedTabs, type SegmentedTabItem } from "@/shared/ui/composites/SegmentedTabs";
import { Caption, Text } from "@/shared/ui/primitives/typography";
import type { Artist, Attendance, Participation, Rehearsal } from "@/shared/types";

import { EVENING_SECTION_ORDER, eveningSectionOf, type EveningSectionKey } from "../../lib/eveningCensus";
import type { AttendanceTally } from "../../lib/attendanceStats";
import { AbsenceSpanSheet } from "../AbsenceSpanSheet";
import { ArtistRow } from "../ArtistRow";
import { useEveningSectionName } from "./ComingSystem";

type DensityId = "LIST" | "ROLL_CALL";

const SECTION_DOT: Readonly<Record<EveningSectionKey, string>> = {
  S: "bg-ethereal-incense",
  A: "bg-ethereal-amethyst",
  T: "bg-ethereal-lapis",
  B: "bg-ethereal-sage",
  players: "bg-ethereal-graphite",
  other: "bg-ethereal-graphite",
};

interface RollCallProps {
  readonly rehearsal: Rehearsal;
  readonly cast: readonly Participation[];
  readonly artistMap: ReadonlyMap<string, Artist>;
  readonly attendanceMap: ReadonlyMap<string, Attendance>;
  readonly stats: AttendanceTally;
  /** A manager may excuse a singer across a span; a stand-in may not. */
  readonly allowSpan: boolean;
}

interface RollGroup {
  readonly key: EveningSectionKey;
  readonly seats: readonly Participation[];
}

export const RollCall = ({
  rehearsal,
  cast,
  artistMap,
  attendanceMap,
  stats,
  allowSpan,
}: RollCallProps): React.JSX.Element => {
  const { t } = useTranslation();
  const sectionName = useEveningSectionName();
  const [density, setDensity] = useState<DensityId>("ROLL_CALL");
  const [onlyGaps, setOnlyGaps] = useState(false);

  // The filter has nothing left to find once the last gap is filled.
  useEffect(() => {
    if (onlyGaps && stats.none === 0) setOnlyGaps(false);
  }, [onlyGaps, stats.none]);

  /* One sheet for the whole roster, named by whoever opened it. The setter is
     what the rows receive, so the callback stays stable across re-renders and
     the memoized rows keep their optimistic state through a roll call. */
  const [spanArtistId, setSpanArtistId] = useState<string | null>(null);
  const openSpan = useCallback((artistId: string) => setSpanArtistId(artistId), []);
  const closeSpan = useCallback(() => setSpanArtistId(null), []);
  const spanArtist = spanArtistId ? artistMap.get(spanArtistId) : undefined;

  const groups = useMemo<RollGroup[]>(() => {
    const bySection = new Map<EveningSectionKey, Participation[]>();
    for (const seat of cast) {
      if (onlyGaps && attendanceMap.get(String(seat.id))?.status) continue;
      const artist = artistMap.get(String(seat.artist));
      const key = eveningSectionOf(artist?.voice_type ?? seat.artist_voice_type, seat.default_voice_line);
      bySection.set(key, [...(bySection.get(key) ?? []), seat]);
    }
    return EVENING_SECTION_ORDER.flatMap((key) => {
      const seats = bySection.get(key);
      return seats ? [{ key, seats }] : [];
    });
  }, [cast, artistMap, attendanceMap, onlyGaps]);

  const densities: SegmentedTabItem<DensityId>[] = [
    { id: "LIST", label: t("rehearsals.inspector.density_list", "Lista"), Icon: List },
    { id: "ROLL_CALL", label: t("rehearsals.inspector.density_cards", "Karty"), Icon: LayoutGrid },
  ];

  if (cast.length === 0) {
    return (
      <Text size="sm" color="muted" className="italic">
        {t("rehearsals.evening.roll.nobody", "Na tę próbę nikogo nie wezwano.")}
      </Text>
    );
  }

  return (
    <div className="flex flex-col">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SegmentedTabs
          iconOnly
          items={densities}
          value={density}
          onChange={setDensity}
          ariaLabel={t("rehearsals.inspector.density", "Widok listy")}
        />
        {stats.none > 0 && (
          <FilterToggle
            label={t("rehearsals.evening.roll.gaps", "{{count}} bez wpisu", { count: stats.none })}
            pressed={onlyGaps}
            onToggle={() => setOnlyGaps((current) => !current)}
          />
        )}
      </div>

      {groups.map((group) => (
        <section key={group.key} aria-label={sectionName(group.key)}>
          <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-hairline bg-ethereal-marble/95 py-2.5">
            <span aria-hidden="true" className={cn("size-2 rounded-full", SECTION_DOT[group.key])} />
            <Text as="span" size="base" weight="medium">
              {sectionName(group.key)}
            </Text>
            <Caption color="muted" className="tabular-nums">
              {group.seats.length}
            </Caption>
          </div>
          <div
            className={cn(
              density === "ROLL_CALL" ? "grid grid-cols-1 gap-3 py-4 sm:grid-cols-2 xl:grid-cols-3" : "flex flex-col",
            )}
          >
            {group.seats.map((seat) => {
              const artist = artistMap.get(String(seat.artist));
              if (!artist) return null;
              return (
                <ArtistRow
                  key={seat.id}
                  part={seat}
                  artist={artist}
                  existingRecord={attendanceMap.get(String(seat.id))}
                  rehearsalId={String(rehearsal.id)}
                  density={density === "ROLL_CALL" ? "rollcall" : "compact"}
                  onOpenSpan={allowSpan ? openSpan : undefined}
                />
              );
            })}
          </div>
        </section>
      ))}

      {/* Mounted, not conditional: the sheet animates out, and unmounting it
          on close would cut that short. The id going null is what shuts it. */}
      {allowSpan && (
        <AbsenceSpanSheet
          isOpen={!!spanArtist}
          onClose={closeSpan}
          artistId={spanArtist ? String(spanArtist.id) : null}
          artistName={spanArtist ? `${spanArtist.first_name} ${spanArtist.last_name}` : ""}
          anchorDate={rehearsal.date_time}
          anchorTimezone={rehearsal.timezone}
        />
      )}
    </div>
  );
};
