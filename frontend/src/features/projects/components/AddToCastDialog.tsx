/**
 * @file AddToCastDialog.tsx
 * @description `Dodaj do obsady`: the roster members not yet in the cast, as a
 * dialog over Obsada (`.ai/04` § Inside the sheet: nothing stands open beside
 * a list). A search, the sections as tabs with their sizes, and a row per
 * member with what decides a casting at a glance: the section, the voice
 * where it differs from it, the tessitura and the sight-reading, then
 * `Dodaj`. An empty section's dashed act in the choir system opens it on that
 * section. It stays open for the next addition; a member added leaves its
 * list.
 * @module features/projects/components/AddToCastDialog
 */

import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";

import { SectionDot } from "@/features/artists/components/SectionDot";
import { TessituraNames } from "@/features/artists/components/Tessitura";
import { VOICE_SECTIONS } from "@/features/artists/constants/voiceSections";
import { usePitchNotation } from "@/features/artists/hooks/usePitchNotation";
import { rowRanges } from "@/features/artists/lib/vocalRangeProposal";
import { foldDiacritics } from "@/shared/lib/text";
import { artistRoleLabel, isSingingVoiceType } from "@/shared/lib/voiceTypes";
import { Avatar } from "@/shared/ui/composites/Avatar";
import { RecordGroup, RecordRow, type RecordColumn } from "@/shared/ui/composites/RecordList";
import { SheetDialog } from "@/shared/ui/composites/SheetDialog";
import { SheetTabs, type SheetTabItem } from "@/shared/ui/composites/SheetTabs";
import { useHappenedHere } from "@/shared/lib/useHappenedHere";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { Button } from "@/shared/ui/primitives/Button";
import { Input } from "@/shared/ui/primitives/Input";

import type { CastGroupKey, PoolEntry } from "../hooks/useProjectCast";

type TabId = CastGroupKey | "ALL";

const POOL_COLUMNS: readonly RecordColumn[] = [{ width: "xl", align: "start", compact: "stack" }];

const GROUP_ORDER: readonly CastGroupKey[] = [...VOICE_SECTIONS.map((section) => section.key), "outside"];

const SECTION_HEAD: Readonly<Record<string, string>> = { S: "SOP", A: "ALT", T: "TEN", B: "BAS" };

interface AddToCastDialogProps {
  readonly pool: readonly PoolEntry[];
  /** The section the dialog opens on; all of them by default. */
  readonly initialGroup: CastGroupKey | null;
  readonly processingId: string | null;
  readonly onAdd: (artistId: string) => void;
  readonly onClose: () => void;
}

const PoolRow = ({
  entry,
  isBusy,
  onAdd,
}: {
  readonly entry: PoolEntry;
  readonly isBusy: boolean;
  readonly onAdd: () => void;
}): React.JSX.Element => {
  const { t } = useTranslation();
  const notation = usePitchNotation();
  const { artist } = entry;
  const accent = VOICE_SECTIONS.find((section) => section.key === entry.group)?.accent;
  const sings = isSingingVoiceType(entry.voiceType);
  const { assessed, proposed } = rowRanges(artist);
  const voice =
    entry.voiceType && SECTION_HEAD[entry.group] !== entry.voiceType
      ? artistRoleLabel(t, entry.voiceType, entry.instrument)
      : null;
  const sightReading =
    sings && artist.sight_reading_skill != null
      ? t("projects.cast.card.a_vista", "a vista {{score}}/5", { score: artist.sight_reading_skill })
      : null;

  return (
    <RecordRow
      title={entry.displayName}
      voice="name"
      leading={<Avatar src={artist.avatar_thumb_url} name={entry.displayName} size="row" accent={accent} />}
      facts={[voice, sightReading]}
      meta={[
        sings || assessed || proposed ? (
          <TessituraNames assessed={assessed} proposed={proposed} notation={notation} />
        ) : null,
      ]}
      actions={
        <Button
          variant="outline"
          size="sm"
          isLoading={isBusy}
          onClick={onAdd}
          aria-label={t("projects.cast.card.add_aria", "Dodaj {{name}} do obsady", { name: entry.displayName })}
        >
          {t("projects.cast.add.one", "Dodaj")}
        </Button>
      }
    />
  );
};

export const AddToCastDialog = ({
  pool,
  initialGroup,
  processingId,
  onAdd,
  onClose,
}: AddToCastDialogProps): React.JSX.Element => {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<TabId>(initialGroup ?? "ALL");

  const groupLabel = (key: CastGroupKey): string => {
    const section = VOICE_SECTIONS.find((candidate) => candidate.key === key);
    return section ? t(section.labelKey, section.defaultLabel) : t("artists.groups.outside", "Poza sekcjami");
  };

  const found = useMemo(() => {
    const needle = foldDiacritics(query.trim());
    if (!needle) return pool;
    return pool.filter((entry) => foldDiacritics(`${entry.displayName} ${entry.voiceLabel}`).includes(needle));
  }, [pool, query]);

  const groups = GROUP_ORDER.map((key) => ({
    key,
    entries: found.filter((entry) => entry.group === key),
  })).filter((group) => group.entries.length > 0 || group.key === initialGroup);

  const tabs: SheetTabItem<TabId>[] = [
    { id: "ALL", label: t("artists.filters.all", "Tutti"), count: found.length },
    ...groups.map((group) => ({ id: group.key, label: groupLabel(group.key), count: group.entries.length })),
  ];
  const shown = tab === "ALL" ? groups.filter((group) => group.entries.length > 0) : groups.filter((g) => g.key === tab);
  const isEmpty = shown.every((group) => group.entries.length === 0);
  // Ruled when this viewer adds the last member, not when the dialog opens on a full cast.
  const castHere = useHappenedHere(pool.length === 0);

  return (
    <SheetDialog
      isOpen
      onClose={onClose}
      size="xl"
      title={t("projects.cast.add.title", "Dodaj do obsady")}
      footer={
        <Button type="button" variant="outline" onClick={onClose}>
          {t("projects.cast.add.done", "Gotowe")}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          type="search"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          leftIcon={<Search size={16} aria-hidden="true" />}
          placeholder={t("projects.cast.search_placeholder", "Szukaj artysty...")}
          aria-label={t("projects.cast.search_placeholder", "Szukaj artysty...")}
        />
        <SheetTabs
          items={tabs}
          value={tab}
          onChange={setTab}
          ariaLabel={t("projects.cast.add.sections_aria", "Sekcje zespołu")}
          dense
        />
        {isEmpty ? (
          <StatePanel
            variant="inline"
            className="py-10"
            sign={query.trim() ? undefined : pool.length === 0 ? { kind: "final", ruled: castHere } : { kind: "rest" }}
            icon={<Search size={24} aria-hidden="true" />}
            title={
              query.trim()
                ? t("projects.cast.empty_no_matches", "Brak wyników")
                : t("projects.cast.empty_available", "Cały zespół jest w obsadzie")
            }
          />
        ) : (
          shown.map((group) => {
            const accent = VOICE_SECTIONS.find((section) => section.key === group.key)?.accent;
            return (
              <RecordGroup
                key={group.key}
                label={groupLabel(group.key)}
                mark={accent ? <SectionDot accent={accent} /> : undefined}
                size={group.entries.length}
                columns={POOL_COLUMNS}
              >
                {group.entries.map((entry) => (
                  <PoolRow
                    key={entry.artist.id}
                    entry={entry}
                    isBusy={processingId === String(entry.artist.id)}
                    onAdd={() => onAdd(String(entry.artist.id))}
                  />
                ))}
              </RecordGroup>
            );
          })
        )}
      </div>
    </SheetDialog>
  );
};
