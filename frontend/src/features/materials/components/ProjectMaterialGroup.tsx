/**
 * @file ProjectMaterialGroup.tsx
 * @description One project in the songbook, a section on the sheet: its title
 * as the section's label (a link to the project's first page), its day and
 * what the reader is to it beside the title, the offline download as its one
 * act, then its rows. The first row is `Nuty`, the project's score stand with
 * where the reader stopped on this device, as on the project's index; the
 * pieces follow in the order they will be sung (`PieceRow`).
 *
 * Inside a member preview it shows what the member has and opens nothing that
 * would act as the manager: the stand's row stays, without its link, and the
 * title does not lead into the manager's own pages.
 * @module features/materials/components
 */

import React, { useId } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookOpen } from "lucide-react";

import { useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { RecordList, RecordRow } from "@/shared/ui/composites/RecordList";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Text } from "@/shared/ui/primitives/typography";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { PieceRow, SONGBOOK_COLUMNS, SONGBOOK_LEADING } from "./PieceRow";
import { OfflineDownloadControl } from "./OfflineDownloadControl";
import { useScoreStandPath } from "../hooks/useScoreStandPath";
import { isReadinessWithheld, practisedProgram } from "../lib/readiness";
import { materialsProjectPath } from "../lib/materialsViews";
import { useStandPlace } from "../stand/standResume";
import type { MaterialsDashboardGroup } from "../types/materials.dto";

interface ProjectMaterialGroupProps {
  group: MaterialsDashboardGroup;
}

export const ProjectMaterialGroup = ({
  group,
}: ProjectMaterialGroupProps): React.JSX.Element => {
  const { t } = useTranslation();
  // Inside a member preview the session is still the manager's, so anything
  // that writes or opens their own tools would act as them on a screen that
  // promises only to look.
  const { isPreview } = useArtistPreview();
  const headingId = useId();
  const standPath = useScoreStandPath();
  const { project } = group;
  const isArchived = project.status === "DONE";
  const hasProgram = group.program.length > 0;
  const standPlace = useStandPlace(project.id);

  // Only the music this singer is given counts: an instrumental item has no
  // part to report on, so it cannot be what keeps the count short.
  const practised = practisedProgram(group.program);
  const ready = practised.filter((item) => item.piece.my_readiness === "READY").length;
  // No seat, no readiness to report: a reader who runs the project rather
  // than sings it is told what they are to it instead. The absence of a
  // participation is the test, so a stand-in who also sings keeps the count.
  const hasNoSeat = group.participationId === null;
  const role = group.isConducting
    ? t("materials.project.conducting", "prowadzisz")
    : group.isManaging
      ? t("materials.project.managing", "zarządzasz")
      : t("materials.project.standing_in", "asystujesz");
  // A withheld readiness is named once here rather than missing from every
  // row, where "0 of 5" would read as a claim nobody made.
  const standing = isArchived || practised.length === 0
    ? null
    : hasNoSeat
      ? role
      : isReadinessWithheld(group.program)
        ? t("materials.project.readiness_withheld", "gotowość ukryta")
        : t("materials.project.readiness_count", "{{ready}} z {{total}} gotowych", {
            ready,
            total: practised.length,
          });
  const day = formatLocalizedDate(
    project.date_time,
    isArchived ? { day: "numeric", month: "long", year: "numeric" } : { day: "numeric", month: "long" },
    undefined,
    project.location?.timezone,
  );

  const titleOf = (pieceId: string): string | null =>
    group.program.find((item) => item.piece.id === pieceId)?.piece.title ?? null;
  const resumeTitle = standPlace ? titleOf(standPlace.pieceId) : null;
  const standLine = isPreview
    ? null
    : standPlace && resumeTitle
      ? t("score_stand.resume_line", "{{title}} · s. {{page}}", { title: resumeTitle, page: standPlace.page })
      : t("score_stand.from_start", "od początku");

  let sung = 0;
  const numbered = [...group.program]
    .sort((a, b) => a.order - b.order)
    .map((item) => {
      if (!item.is_encore) sung += 1;
      return { item, number: item.is_encore ? null : sung };
    });

  return (
    <section aria-labelledby={headingId}>
      <SectionLabel
        id={headingId}
        count={standing ? `${day}, ${standing}` : day}
        action={hasProgram && !isArchived ? <OfflineDownloadControl group={group} /> : undefined}
      >
        {isPreview ? (
          project.title
        ) : (
          <Link to={materialsProjectPath(project.id)} className="rounded-control hover:text-ethereal-ink focus-ring">
            {project.title}
          </Link>
        )}
      </SectionLabel>

      {hasProgram ? (
        <RecordList label={project.title} columns={SONGBOOK_COLUMNS}>
          {/* The stand turns from piece to piece, so a rehearsal stays on one
              page: it heads the rows while the project is live. */}
          {!isArchived && (
            <RecordRow
              open={isPreview ? undefined : { to: standPath({ projectId: project.id }) }}
              title={t("score_stand.index_entry", "Nuty")}
              voice="name"
              leading={
                <span className={SONGBOOK_LEADING}>
                  <BookOpen size={16} className="text-ethereal-graphite" aria-hidden="true" />
                </span>
              }
              facts={[standLine]}
            />
          )}
          {numbered.map(({ item, number }) => (
            <PieceRow
              key={item.piece.id}
              piece={item.piece}
              projectId={project.id}
              number={number}
              hideReadiness={hasNoSeat || isArchived}
            />
          ))}
        </RecordList>
      ) : (
        <Text as="p" size="base" color="graphite" className="border-t border-hairline py-3">
          {t("materials.project.empty_program", "Program jeszcze się układa.")}
        </Text>
      )}
    </section>
  );
};
