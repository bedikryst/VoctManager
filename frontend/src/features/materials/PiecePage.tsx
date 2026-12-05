/**
 * @file PiecePage.tsx
 * @description A piece's page: a page of the project, standing in its sheet
 * beside the index (`ShellSheet`), for a singer at the songbook's address and
 * for a manager inside the project's own sheet (`usePiecePagePath`). The
 * sheet hands it a `PieceSheet`: where the page turns, and what each reader's
 * role adds to it.
 *
 * The head: the title in Cormorant, the composer under it, a line of facts
 * joined by commas, the reader's own part in ink ("Śpiewasz: Alt 1"), then
 * the score as the page's one gold action, which opens the project's score
 * stand at this piece (`ProjectScoreStand`); the piece's other editions open
 * here. The piece's place in the programme is not on the page: the phone's
 * running head says it, and on the desk the index marks the piece. Below it
 * the practice sections, in the sheet's grammar: the audio keeps playing
 * under the score, the practice console is a slip with its modes as one switch,
 * and a pitch pipe pre-highlights the piece's tonic. "Na próbach" leads them,
 * and a manager's "Głosy w tym utworze" stands over the divisi. On a phone
 * the surface is split into Ćwicz / Tekst / Obsada tabs to kill the scroll;
 * from `lg:` up everything fans into two columns, and the page closes on the
 * turn to the previous and next piece.
 *
 * The manager's member preview renders this same page without a sheet, from
 * its own query string. There every control is inert and nothing but the
 * reading survives: each of them resolves from the CALLER, so a score would
 * open under the manager's watermark and burn a copy number in the singer's
 * name. What the page is for in a preview is the half of the songbook that
 * lives nowhere else: the singer's part, the conductor's note to them, the
 * text and the divisi.
 * @module features/materials/PiecePage
 */
import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { toast } from "sonner";
import { ArrowLeft, ArrowUpRight, EyeOff, Languages, Lock, Music2, Users, Youtube } from "lucide-react";

import { useAuth } from "@/app/providers/AuthProvider";
import { previewSongbookPath, useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { INERT_SURFACE } from "@/shared/ui/primitives/inertSurface";
import { isManager } from "@/shared/auth/rbac";
import { ScoreStandModal, scoreStandAccessFor } from "@/features/annotations";
import { useStandHoldsItem } from "@/features/projects/hooks/useStandHoldsItem";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { SheetTabs } from "@/shared/ui/composites/SheetTabs";
import { PitchPipe, parseMusicalKeyTonic } from "@/shared/ui/instruments/PitchPipe";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { Button } from "@/shared/ui/primitives/Button";
import { Eyebrow, Heading, Text } from "@/shared/ui/primitives/typography";
import { cn } from "@/shared/lib/utils";
import { getReferenceRecordingLinks } from "@/features/archive/constants/referenceRecordings";
import { getArchiveEpochLabel } from "@/features/archive/constants/archiveEpochs";
import { getPiecePdfLinks, type PiecePdfLink } from "@/features/archive/constants/piecePdfs";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { NotAPlace } from "@/shared/lib/navigation/shellMemory";

import { useMaterialsData } from "./hooks/useMaterialsData";
import { useScoreStandPath } from "./hooks/useScoreStandPath";
import { useSetPieceReadiness } from "./api/materials.queries";
import { MaterialsService } from "./api/materials.service";
import { ReadinessControl } from "./components/ReadinessControl";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { PieceLyricsViewer } from "./components/PieceLyricsViewer";
import { PieceDivisiRoster } from "./components/PieceDivisiRoster";
import { PieceTurnFoot } from "./components/PieceTurnNav";
import { PieceTitle } from "./components/PieceHeadLines";
import { VoiceMixerPanel } from "./player/VoiceMixerPanel";
import { TempoGiustoPlayer } from "./player/TempoGiustoPlayer";
import { practiceTracksOf, tempoGiustoTracksOf } from "./player/PracticePlayerProvider";
import { practiceDiagnostics } from "./player/practicePlayerDiagnostics";
import { RehearsalSection } from "./player/RehearsalSection";
import type { PieceTurn } from "./lib/pieceTurn";
import type { MaterialsReadinessStatus } from "./types/materials.dto";

type PieceTab = "practice" | "text" | "cast";

const pdfFileName = (label: string): string => (label.toLowerCase().endsWith(".pdf") ? label : `${label}.pdf`);

/**
 * An edition as a singer is told about it: its publisher and year ("Carus,
 * 2003"), else its place among the piece's editions. Never the upload's file
 * name, which is the librarian's and can be anything; that name stays only on
 * a downloaded file.
 */
const imprintOf = (pdf: PiecePdfLink): string | null =>
  [pdf.publisher, pdf.edition_year].filter(Boolean).join(", ") || null;

const editionName = (pdf: PiecePdfLink, index: number, count: number, t: TFunction): string => {
  const imprint = imprintOf(pdf);
  if (imprint) return t("materials.piece_page.edition_imprint", "Wydanie {{imprint}}", { imprint });
  return count > 2
    ? t("materials.piece_page.edition_number", "Wydanie {{number}}", { number: index + 1 })
    : t("materials.piece_page.edition_other", "Inne wydanie");
};

/** What the sheet a piece page stands in gives it. */
export interface PieceSheet {
  /** Where the page turns; null while the programme is not known. */
  readonly turn: PieceTurn | null;
  /** The project's first page: where "not found" leads back to. */
  readonly firstPagePath: string;
  /** "Na próbach", as this reader is told it. */
  readonly rehearsals: React.ReactNode;
  /** A manager's reading: the voices block and the piece's library card. */
  readonly manager?: {
    readonly voices: React.ReactNode;
    readonly libraryPath: string;
  };
}

/** One motion per surface: inside a sheet, the sheet turns the page. */
const PieceFrame = ({
  inSheet,
  children,
}: {
  readonly inSheet: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => (inSheet ? <>{children}</> : <PageTransition>{children}</PageTransition>);

interface PiecePageProps {
  readonly projectId: string;
  readonly pieceId: string;
  /** Absent in the member preview, which renders the page on its own. */
  readonly sheet?: PieceSheet;
}

export const PiecePage = ({ projectId, pieceId, sheet }: PiecePageProps): React.JSX.Element => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const standHoldsItem = useStandHoldsItem();
  const standPath = useScoreStandPath();
  const { isPreview, artist: previewArtist } = useArtistPreview();

  /** A preview leads back to its own songbook; a sheet to the project's first page. */
  const backPath =
    sheet?.firstPagePath ?? (isPreview && previewArtist ? previewSongbookPath(previewArtist.id) : "/panel/materials");

  const { isLoading, filteredGroups } = useMaterialsData("", !!user);
  const readinessMutation = useSetPieceReadiness();
  const [tab, setTab] = useState<PieceTab>("practice");
  const [openEdition, setOpenEdition] = useState<PiecePdfLink | null>(null);
  const [openingScore, setOpeningScore] = useState(false);

  const inSheet = sheet !== undefined;

  if (isLoading) {
    return (
      <div className="flex min-h-105 items-center justify-center">
        <EtherealLoader fullHeight={false} />
      </div>
    );
  }

  const group = filteredGroups.find((g) => g.project.id === projectId);
  const programItem = group?.program.find((item) => item.piece.id === pieceId);

  if (!group || !programItem) {
    return (
      <PieceFrame inSheet={inSheet}>
        <NotAPlace />
        <div className="max-w-3xl pt-10">
          <StatePanel
            icon={<Music2 size={26} aria-hidden="true" />}
            title={t("materials.piece_page.not_found_title", "Nie znaleziono utworu")}
            description={t(
              "materials.piece_page.not_found_desc",
              "Ten utwór nie jest już dostępny w Twoim śpiewniku lub link jest nieaktualny.",
            )}
            actions={
              <Button variant="secondary" asChild>
                <Link to={backPath}>
                  {sheet
                    ? t("materials.piece_page.back_to_project", "Wróć do projektu")
                    : t("materials.piece_page.back_to_songbook", "Wróć do śpiewnika")}
                </Link>
              </Button>
            }
          />
        </div>
      </PieceFrame>
    );
  }

  const { piece } = programItem;
  const isArchived = group.project.status === "DONE";
  const pdfLinks = getPiecePdfLinks({ editions: piece.editions });
  // The project's stand at this piece, so the next piece is one key away;
  // the piece's own edition here only where a built book leaves it out.
  const openPrimaryScore = async () => {
    if (!pdfLinks[0] || openingScore) return;
    setOpeningScore(true);
    const onStand = await standHoldsItem(group.project.id, programItem.order, group.project.has_score_pdf);
    setOpeningScore(false);
    if (onStand) navigate(standPath({ projectId: group.project.id, pieceId: piece.id }));
    else setOpenEdition(pdfLinks[0]);
  };
  const referenceLinks = getReferenceRecordingLinks({ recordings: piece.recordings });
  const tempoGiustoTracks = tempoGiustoTracksOf(piece);
  const suggestedTonic = piece.musical_key ? parseMusicalKeyTonic(piece.musical_key) : null;
  const myPart = piece.my_casting?.voice_line_display || piece.my_casting?.voice_line || null;
  const mySolos = piece.my_solos ?? [];
  const givesPitch = Boolean(piece.my_casting?.gives_pitch) || mySolos.some((solo) => solo.gives_pitch);

  const composerName = piece.composer
    ? `${piece.composer.first_name || ""} ${piece.composer.last_name}`.trim()
    : t("materials.piece.traditional", "Tradycyjny / Nieznany");
  const composerYears = piece.composer?.birth_year
    ? `${piece.composer.birth_year}–${piece.composer.death_year || ""}`
    : "";

  const facts = [
    piece.voicing,
    piece.estimated_duration != null && piece.estimated_duration > 0
      ? t("materials.piece_page.duration_min", "{{count}} min", {
          count: Math.round(piece.estimated_duration / 60) || 1,
        })
      : null,
    piece.musical_key,
    piece.epoch ? getArchiveEpochLabel(piece.epoch, t) : null,
    piece.is_instrumental ? t("materials.piece.instrumental_badge", "Instrumentalny") : null,
  ].filter((fact): fact is string => Boolean(fact));

  const turn = sheet?.turn ?? null;
  const myLines = [
    ...(myPart ? [myPart] : []),
    ...mySolos.map((solo) =>
      solo.label
        ? t("materials.piece_page.my_solo_clause", "solo „{{label}}”", { label: solo.label })
        : t("materials.piece_page.my_solo_bare", "solo"),
    ),
  ];

  // A conductor views their own project's materials but has no participation to
  // self-report against — the readiness console is a singer-only affordance, so
  // the slot itself is absent for them, in a preview too. Absent as well on
  // music the reader is not given: there is nothing to learn on an
  // instrumental item withheld from a singer.
  const hasReadinessSlot = !group.isConducting && Boolean(group.participationId) && !piece.materials_withheld;
  // A withheld readiness (`null`, what a manager's preview is served) empties
  // the control from the other side: there is no current value to put in it,
  // and NOT_STARTED would be an answer nobody gave. The slot still states the
  // withholding rather than vanishing — a section that is simply gone reads as
  // "this person has no such control".
  const reportableReadiness: MaterialsReadinessStatus | null = hasReadinessSlot ? piece.my_readiness : null;

  const handleReadinessChange = (status: MaterialsReadinessStatus) => {
    if (!group.participationId) return;
    readinessMutation.mutate(
      { participationId: group.participationId, pieceId: piece.id, status },
      {
        onError: () => toast.error(t("materials.readiness.save_error", "Nie udało się zapisać gotowości.")),
      },
    );
  };

  const TABS = [
    { id: "practice" as const, label: t("materials.piece_page.tab_practice", "Ćwicz"), Icon: Music2 },
    { id: "text" as const, label: t("materials.piece_page.tab_text", "Tekst"), Icon: Languages },
    { id: "cast" as const, label: t("materials.piece_page.tab_cast", "Obsada"), Icon: Users },
  ];

  /** Hidden on mobile when not the active tab; always shown from `lg:` up. */
  const tabVisibility = (owner: PieceTab): string => cn(tab !== owner && "hidden", "lg:block");

  return (
    <PieceFrame inSheet={inSheet}>
      <div className="cursor-default space-y-7 pb-28 lg:pb-12">
        {/* ── head ─────────────────────────────────────────────────── */}
        <header>
          {!sheet && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
              <Link
                to={backPath}
                className="-ml-2 inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-ethereal-graphite transition-colors hover:bg-ethereal-marble/40 hover:text-ethereal-ink"
              >
                <ArrowLeft size={14} aria-hidden="true" />
                <Eyebrow color="muted">{t("materials.piece_page.back_short", "Śpiewnik")}</Eyebrow>
              </Link>
              <Eyebrow color="muted" className="truncate">
                {group.project.title} · {formatLocalizedDate(group.project.date_time)}
              </Eyebrow>
            </div>
          )}

          <PieceTitle>{piece.title}</PieceTitle>
          <Heading
            as="p"
            size={null}
            weight="normal"
            color="graphite"
            className="text-[22px] italic leading-[1.2] tracking-normal lining-nums lg:text-[25px]"
          >
            {composerName}
            {composerYears && `, ${composerYears}`}
          </Heading>
          {facts.length > 0 && (
            <Text as="p" size="sm" color="muted" className="mt-2.5">
              {facts.join(", ")}
            </Text>
          )}

          {/* The reader's own part leads, since it is why the singer is here:
              one line in ink, the part and any solo set heavier. */}
          {myLines.length > 0 && (
            <Text as="p" className="mt-3.5">
              {t("materials.piece_page.you_sing", "Śpiewasz:")}{" "}
              {myLines.map((line, index) => (
                <React.Fragment key={`${index}-${line}`}>
                  {index > 0 && ", "}
                  <Text as="span" size={null} weight="semibold" color="inherit">
                    {line}
                  </Text>
                </React.Fragment>
              ))}
              {givesPitch && `, ${t("materials.piece_page.gives_pitch_clause", "podajesz ton")}`}
            </Text>
          )}

          {/* the score: the page's one gold action */}
          {!isArchived && (
            <div inert={isPreview} className={cn("mt-6 flex flex-wrap items-center gap-2", isPreview && INERT_SURFACE)}>
              {pdfLinks.length > 0 ? (
                <Button
                  variant="primary"
                  onClick={() => void openPrimaryScore()}
                  disabled={openingScore}
                >
                  {t("materials.piece_page.open_music", "Otwórz nuty")}
                </Button>
              ) : (
                <Text as="span" size="sm" color="muted" className="mr-3">
                  {t("materials.piece.no_pdf", "Nuty niedostępne")}
                </Text>
              )}
              {pdfLinks.slice(1).map((pdf, index) => (
                <Button key={pdf.id} variant="ghost" onClick={() => setOpenEdition(pdf)}>
                  {editionName(pdf, index + 1, pdfLinks.length, t)}
                </Button>
              ))}
              {sheet?.manager && (
                <Button variant="ghost" asChild>
                  <Link to={sheet.manager.libraryPath}>
                    {t("materials.piece_page.library_card", "Karta w bibliotece")}
                  </Link>
                </Button>
              )}
            </div>
          )}
        </header>

        {isArchived ? (
          sheet?.manager ? (
            <div className="flex max-w-155 flex-col items-start gap-3">
              <Text as="p" size="md" color="graphite">
                {t(
                  "materials.piece_page.closed_manager",
                  "Projekt jest zakończony, więc jego nuty i ścieżki nie są już w śpiewniku. Utwór i jego materiały są w bibliotece.",
                )}
              </Text>
              <Button variant="ghost" className="-ml-5" asChild>
                <Link to={sheet.manager.libraryPath}>
                  {t("materials.piece_page.library_card", "Karta w bibliotece")}
                </Link>
              </Button>
            </div>
          ) : (
            <StatePanel
              icon={<Lock size={26} aria-hidden="true" />}
              title={t("materials.piece.access_locked_title", "Dostęp Zablokowany")}
              description={t(
                "materials.piece.access_locked_desc",
                "Projekt został zakończony. Materiały ćwiczeniowe nie są już dostępne ze względu na ochronę własności intelektualnej.",
              )}
            />
          )
        ) : (
          <>
            {/* ── mobile tab switcher (desktop shows every column) ──────── */}
            <div className="lg:hidden">
              <SheetTabs
                items={TABS}
                value={tab}
                onChange={setTab}
                ariaLabel={t("materials.piece_page.tabs_aria", "Sekcje utworu")}
              />
            </div>

            <div className="space-y-7 lg:grid lg:grid-cols-5 lg:gap-x-10 lg:gap-y-7 lg:space-y-0 cover-wide:gap-x-14">
              {/* ── main column ────────────────────────────────────────── */}
              <div className="space-y-7 lg:col-span-3">
                {sheet && (
                  <section className={tabVisibility("practice")}>
                    <SectionLabel>{t("materials.piece_page.rehearsals_section", "Na próbach")}</SectionLabel>
                    {sheet.rehearsals}
                  </section>
                )}

                {/* voice mixer — the practice console */}
                {practiceTracksOf(piece).length > 0 && (
                  <section className={tabVisibility("practice")}>
                    {/* Five quick taps on the label toggle the engine's
                        diagnostics log: the way in from a home-screen app,
                        which has no address bar. */}
                    <div onClick={practiceDiagnostics.tap}>
                      <SectionLabel>{t("materials.piece_page.mixer_section", "Konsola ćwiczeń")}</SectionLabel>
                    </div>
                    <div inert={isPreview} className={cn(isPreview && INERT_SURFACE)}>
                      <VoiceMixerPanel piece={piece} projectId={group.project.id} />
                    </div>
                  </section>
                )}

                {/* tempo giusto — the conductor's target reading, apart from the mix */}
                {tempoGiustoTracks.length > 0 && (
                  <section className={tabVisibility("practice")}>
                    <SectionLabel>{t("materials.player.tempo_giusto", "Tempo giusto")}</SectionLabel>
                    <div inert={isPreview} className={cn("space-y-2", isPreview && INERT_SURFACE)}>
                      {tempoGiustoTracks.map((track) => (
                        <TempoGiustoPlayer key={track.id} piece={piece} projectId={group.project.id} track={track} />
                      ))}
                    </div>
                    <Text size="xs" color="muted" className="mt-2 px-1">
                      {t(
                        "materials.piece_page.tempo_giusto_hint",
                        "Nagranie w tempie docelowym — tak, jak utwór ma zabrzmieć na koncercie.",
                      )}
                    </Text>
                  </section>
                )}

                {/* reference recordings */}
                {referenceLinks.length > 0 && (
                  <section className={tabVisibility("practice")}>
                    <SectionLabel>{t("materials.piece_page.reference_section", "Nagrania referencyjne")}</SectionLabel>
                    {/* One row a recording: who sings it, then the platform,
                        the year and the conductor's pick as its facts. */}
                    <ul
                      inert={isPreview}
                      className={cn("divide-y divide-hairline border-y border-hairline", isPreview && INERT_SURFACE)}
                    >
                      {referenceLinks.map((ref, idx) => {
                        const facts = [
                          ref.performer ? ref.label : null,
                          ref.year ? String(ref.year) : null,
                          ref.is_featured ? t("materials.piece_page.reference_featured", "polecane") : null,
                        ].filter((fact): fact is string => fact !== null);
                        return (
                          <li key={`${ref.platform}-${idx}`}>
                            <a
                              href={ref.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="group flex min-h-13 items-center gap-3 py-2.5 focus-ring-inset"
                            >
                              {ref.platform === "youtube" ? (
                                <Youtube size={16} className="shrink-0 text-ethereal-graphite" aria-hidden="true" />
                              ) : (
                                <Music2 size={16} className="shrink-0 text-ethereal-graphite" aria-hidden="true" />
                              )}
                              <Text as="span" size="base" weight="medium" className="min-w-0 group-hover:underline">
                                {ref.performer ?? ref.label}
                                {facts.length > 0 && (
                                  <Text as="span" size="sm" weight="normal" color="muted">
                                    {`, ${facts.join(", ")}`}
                                  </Text>
                                )}
                              </Text>
                              <ArrowUpRight size={14} className="ml-auto shrink-0 text-ethereal-graphite" aria-hidden="true" />
                            </a>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                {/* lyrics, IPA, translations, program notes — the block brings
                    its own heading, because it is also the thing that knows
                    whether there is any text to name */}
                <div className={tabVisibility("text")}>
                  <PieceLyricsViewer
                    originalLyrics={piece.lyrics_original}
                    lyricsIpa={piece.lyrics_ipa}
                    lyricsIpaSystem={piece.lyrics_ipa_system}
                    translations={piece.translations}
                    programNotes={piece.program_notes}
                  />
                </div>
              </div>

              {/* ── side column ────────────────────────────────────────── */}
              <div className="space-y-7 lg:col-span-2">
                {/* pitch pipe — get your starting note, tonic pre-highlighted;
                    the instrument names itself, so it takes no heading here */}
                <section className={tabVisibility("practice")}>
                  <div inert={isPreview} className={cn(isPreview && INERT_SURFACE)}>
                    <PitchPipe suggestedTonic={suggestedTonic} />
                  </div>
                </section>

                {/* readiness self-report — singer-only, and private to them:
                    a conductor has no participation to report against, and no
                    surface anywhere reads these rows back as a roll-call */}
                {hasReadinessSlot && (
                  <section className={tabVisibility("practice")}>
                    <SectionLabel>{t("materials.piece_page.readiness_section", "Twoja gotowość")}</SectionLabel>
                    {reportableReadiness !== null ? (
                      <ReadinessControl
                        value={reportableReadiness}
                        onChange={handleReadinessChange}
                        disabled={readinessMutation.isPending}
                      />
                    ) : (
                      <div className="flex items-center gap-2.5">
                        <EyeOff size={15} className="shrink-0 text-ethereal-graphite" aria-hidden="true" />
                        <Text size="sm" color="muted">
                          {t("materials.piece_page.readiness_withheld", "Ukryta — widzi ją tylko chórzysta.")}
                        </Text>
                      </div>
                    )}
                    <Text size="xs" color="muted" className="mt-2 px-1">
                      {t(
                        "materials.piece_page.readiness_hint",
                        "Twoja prywatna notatka — nikt poza Tobą jej nie widzi. Zaznaczaj, co masz już przećwiczone.",
                      )}
                    </Text>
                  </section>
                )}

                {/* The conductor's note on the reader's part. The part itself
                    stands in the head, so a part without a note has no section. */}
                {piece.my_casting?.notes && (
                  <section className={tabVisibility("practice")}>
                    <SectionLabel>{t("materials.piece.your_guidelines", "Twoje wytyczne")}</SectionLabel>
                    <blockquote className="border-l-2 border-hairline-strong pl-4">
                      <Text>{piece.my_casting.notes}</Text>
                    </blockquote>
                  </section>
                )}

                {/* The reader's solos, beside the choir part, each passage on its own. */}
                {mySolos.length > 0 && (
                  <section className={tabVisibility("practice")}>
                    <SectionLabel count={mySolos.length}>{t("materials.piece.your_solos", "Twoje solówki")}</SectionLabel>
                    <ul className="divide-y divide-hairline border-y border-hairline">
                      {mySolos.map((solo) => {
                        const facts = [
                          solo.score_reference || null,
                          solo.gives_pitch ? t("materials.piece_page.gives_pitch_clause", "podajesz ton") : null,
                        ].filter((fact): fact is string => fact !== null);
                        return (
                          <li key={solo.id} className="py-3">
                            <Text weight="medium">{solo.label || t("materials.piece.solo_badge", "Solo")}</Text>
                            {facts.length > 0 && (
                              <Text size="sm" color="muted" className="mt-0.5">
                                {facts.join(", ")}
                              </Text>
                            )}
                            {solo.notes && (
                              <blockquote className="mt-2 border-l-2 border-hairline-strong pl-4">
                                <Text size="sm">{solo.notes}</Text>
                              </blockquote>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                {/* the voices against the divisi, for whoever casts them */}
                {sheet?.manager && (
                  <section className={tabVisibility("cast")}>
                    <SectionLabel>{t("materials.piece_page.voices_section", "Głosy w tym utworze")}</SectionLabel>
                    {sheet.manager.voices}
                  </section>
                )}

                {/* divisi */}
                <div className={tabVisibility("cast")}>
                  <PieceDivisiRoster castings={piece.castings} solos={piece.solos ?? []} />
                </div>
              </div>
            </div>
          </>
        )}

        {turn && <PieceTurnFoot turn={turn} />}
      </div>

      {/* Managers write the shared/conductor layers; a project leader with the
          choir-marks scope may aim at the choir's layer too; every other
          chorister gets their own private pencil-mark layer on top of the
          conductor's shared markings. Never mounted in a preview: the openers
          above are inert, and the stand would be the manager's own — their
          annotations, their watermark, their copy number logged against the
          singer's page. */}
      {!isPreview && (
        <ScoreStandModal
          isOpen={openEdition !== null}
          editionId={openEdition?.id ?? null}
          {...scoreStandAccessFor({
            isManager: isManager(user),
            mayMarkForChoir: piece.may_mark_for_choir,
            mayMarkWithConductor: piece.may_mark_with_conductor === true,
          })}
          title={piece.title}
          subtitle={(openEdition && imprintOf(openEdition)) ?? composerName}
          fileName={openEdition ? pdfFileName(openEdition.label) : undefined}
          fetchBlob={openEdition ? () => MaterialsService.fetchScoreEditionBlob(openEdition.id) : null}
          canExport={openEdition?.canExport ?? true}
          preferredFit={openEdition?.wholePage ? "page" : undefined}
          sheetSection={
            /* Rehearsal instrument: starting pitches + practice-player remote,
               in the stand's sheet while the score is open. */
            <RehearsalSection piece={piece} projectId={group.project.id} canEditPitches={isManager(user)} />
          }
          onClose={() => setOpenEdition(null)}
        />
      )}
    </PieceFrame>
  );
};
