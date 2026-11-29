/**
 * @file PiecePage.tsx
 * @description A piece's page: a page of the project, standing in its sheet
 * beside the index (`ShellSheet`), for a singer at the songbook's address and
 * for a manager inside the project's own sheet (`usePiecePagePath`). The
 * sheet hands it a `PieceSheet`: where the page turns, and what each reader's
 * role adds to it.
 *
 * The head reads as the mock sets it: the place in the programme ("3 z 8 w
 * programie"), the title in Cormorant, the composer under it, a line of facts,
 * then the score as the page's one gold action. Below it the practice
 * cockpit, which is not a document dump: the score opens in-app (gated
 * PdfViewer, audio keeps playing underneath), the voice mixer carries one-tap
 * practice presets, and a pitch pipe pre-highlights the piece's tonic. "Na
 * próbach" leads the cockpit, and a manager's "Głosy w tym utworze" stands
 * over the divisi. On a phone the surface is split into Ćwicz / Tekst /
 * Obsada tabs to kill the scroll; from `lg:` up everything fans into two
 * columns, and the page closes on the turn to the previous and next piece.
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
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ArrowLeft, EyeOff, KeyRound, Languages, Lock, Mic2, Music2, User, Users, Youtube } from "lucide-react";

import { useAuth } from "@/app/providers/AuthProvider";
import { previewSongbookPath, useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { INERT_SURFACE } from "@/shared/ui/primitives/inertSurface";
import { isManager } from "@/shared/auth/rbac";
import { ScoreStandModal, scoreStandAccessFor } from "@/features/annotations";
import { ProjectScoreBook } from "@/features/projects/components/ProjectScoreBook";
import { useBookBindsItem } from "@/features/projects/hooks/useBookBindsItem";
import { GlassCard } from "@/shared/ui/composites/GlassCard";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { SheetTabs } from "@/shared/ui/composites/SheetTabs";
import { PitchPipe, parseMusicalKeyTonic } from "@/shared/ui/instruments/PitchPipe";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { Button } from "@/shared/ui/primitives/Button";
import { Emphasis, Eyebrow, Heading, Text } from "@/shared/ui/primitives/typography";
import { cn } from "@/shared/lib/utils";
import { getReferenceRecordingLinks } from "@/features/archive/constants/referenceRecordings";
import { getArchiveEpochLabel } from "@/features/archive/constants/archiveEpochs";
import { getPiecePdfLinks, type PiecePdfLink } from "@/features/archive/constants/piecePdfs";
import { formatLocalizedDate } from "@/shared/lib/time/intl";

import { useMaterialsData } from "./hooks/useMaterialsData";
import { useSetPieceReadiness } from "./api/materials.queries";
import { MaterialsService } from "./api/materials.service";
import { ReadinessControl } from "./components/ReadinessControl";
import { SectionLabel } from "./components/SectionLabel";
import { PieceLyricsViewer } from "./components/PieceLyricsViewer";
import { PieceDivisiRoster } from "./components/PieceDivisiRoster";
import { PieceTurnFoot } from "./components/PieceTurnNav";
import { VoiceMixerPanel } from "./player/VoiceMixerPanel";
import { TempoGiustoPlayer } from "./player/TempoGiustoPlayer";
import { practiceTracksOf, tempoGiustoTracksOf } from "./player/PracticePlayerProvider";
import { playsPresetsOnly } from "./player/practicePlayerEngine";
import { RehearsalSection } from "./player/RehearsalSection";
import type { PieceTurn } from "./lib/pieceTurn";
import type { MaterialsReadinessStatus } from "./types/materials.dto";

type PieceTab = "practice" | "text" | "cast";

const PAGE_TITLE_CLASS = "text-[34px] leading-[1.02] text-balance lining-nums lg:text-[48px] cover-wide:text-[56px]";

const pdfFileName = (label: string): string => (label.toLowerCase().endsWith(".pdf") ? label : `${label}.pdf`);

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
  const bookBindsItem = useBookBindsItem();
  const { isPreview, artist: previewArtist } = useArtistPreview();

  /** A preview leads back to its own songbook; a sheet to the project's first page. */
  const backPath =
    sheet?.firstPagePath ?? (isPreview && previewArtist ? previewSongbookPath(previewArtist.id) : "/panel/materials");

  const { isLoading, filteredGroups } = useMaterialsData("", !!user);
  const readinessMutation = useSetPieceReadiness();
  const [tab, setTab] = useState<PieceTab>("practice");
  const [openEdition, setOpenEdition] = useState<PiecePdfLink | null>(null);
  const [bookOpen, setBookOpen] = useState(false);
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
  const openPrimaryScore = async () => {
    if (!pdfLinks[0] || openingScore) return;
    setOpeningScore(true);
    const inBook = group.project.has_score_pdf && (await bookBindsItem(group.project.id, programItem.order));
    setOpeningScore(false);
    if (inBook) setBookOpen(true);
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
  const eyebrow = sheet
    ? programItem.is_encore || turn?.number === null
      ? t("materials.piece_page.position_encore", "Bis")
      : turn
        ? t("materials.piece_page.position", "{{n}} z {{total}} w programie", { n: turn.number, total: turn.total })
        : null
    : null;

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
          {sheet ? (
            eyebrow && (
              <Text as="p" size={null} weight="medium" color="muted" className="mb-3.5 text-[13px] leading-none">
                {eyebrow}
              </Text>
            )
          ) : (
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

          <Heading as="h1" size={null} weight="medium" className={`mb-2 ${PAGE_TITLE_CLASS}`}>
            {piece.title}
          </Heading>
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
              {facts.join(" · ")}
            </Text>
          )}

          {/* the reader's own part leads, since it's why the chorister is here */}
          {(myPart || mySolos.length > 0 || givesPitch) && (
            <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
              {myPart && (
                <Eyebrow
                  as="span"
                  color="sage"
                  className="flex items-center gap-1 rounded border border-ethereal-sage/30 bg-ethereal-sage/10 px-2 py-0.5"
                >
                  <User size={10} aria-hidden="true" />
                  {t("materials.piece_page.my_part_chip", "Twoja partia: {{part}}", { part: myPart })}
                </Eyebrow>
              )}
              {mySolos.map((solo) => (
                <Eyebrow
                  key={solo.id}
                  as="span"
                  color="amethyst"
                  className="flex items-center gap-1 rounded border border-ethereal-amethyst/30 bg-ethereal-amethyst/10 px-2 py-0.5"
                >
                  <Mic2 size={10} aria-hidden="true" />
                  {solo.label
                    ? t("materials.piece_page.my_solo_chip", "Solo: {{label}}", { label: solo.label })
                    : t("materials.piece.solo_badge", "Solo")}
                </Eyebrow>
              ))}
              {givesPitch && (
                <Eyebrow
                  as="span"
                  color="default"
                  className="flex items-center gap-1 rounded border border-hairline-strong px-2 py-0.5"
                >
                  <KeyRound size={10} aria-hidden="true" />
                  {t("materials.piece_page.gives_pitch", "Ty podajesz ton")}
                </Eyebrow>
              )}
            </div>
          )}

          {/* the score: the page's one gold action */}
          {!isArchived && (
            <div inert={isPreview} className={cn("mt-6 flex flex-wrap items-center gap-2", isPreview && INERT_SURFACE)}>
              {pdfLinks.length > 0 ? (
                <Button
                  variant="primary"
                  casing="sentence"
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
              {pdfLinks.slice(1).map((pdf) => (
                <Button key={pdf.id} variant="ghost" casing="sentence" onClick={() => setOpenEdition(pdf)}>
                  {pdf.label}
                </Button>
              ))}
              {sheet?.manager && (
                <Button variant="ghost" casing="sentence" asChild>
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
              <Button variant="ghost" casing="sentence" className="-ml-5" asChild>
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
                    <SectionLabel>{t("materials.piece_page.mixer_section", "Konsola ćwiczeń")}</SectionLabel>
                    <div inert={isPreview} className={cn(isPreview && INERT_SURFACE)}>
                      <VoiceMixerPanel piece={piece} projectId={group.project.id} />
                    </div>
                    <Text size="xs" color="muted" className="mt-2 px-1">
                      {playsPresetsOnly()
                        ? t(
                            "materials.piece_page.mixer_hint_presets",
                            "Wybierz tryb jednym tapnięciem — ćwicz swoją partię na tle całego chóru.",
                          )
                        : t(
                            "materials.piece_page.mixer_hint",
                            "Wybierz tryb jednym tapnięciem albo dostrój każdy głos osobno — ćwicz swoją partię na tle całego chóru.",
                          )}
                    </Text>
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
                    <div inert={isPreview} className={cn("flex flex-wrap gap-2", isPreview && INERT_SURFACE)}>
                      {referenceLinks.map((ref, idx) => (
                        <a
                          key={`${ref.platform}-${idx}`}
                          href={ref.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-2 rounded-xl border border-ethereal-marble bg-ethereal-alabaster px-4 py-2.5 shadow-glass-solid transition-all hover:bg-ethereal-marble/50 active:scale-95"
                          title={ref.performer ? `${ref.performer}${ref.year ? ` · ${ref.year}` : ""}` : undefined}
                        >
                          {ref.platform === "youtube" ? (
                            <Youtube size={14} className="text-ethereal-crimson" aria-hidden="true" />
                          ) : (
                            <Music2 size={14} className="text-ethereal-sage" aria-hidden="true" />
                          )}
                          <Eyebrow color="default">
                            {ref.is_featured
                              ? t("materials.piece.listen_reference_featured", "Najlepsze · {{label}}", {
                                  label: ref.label,
                                })
                              : ref.performer
                                ? `${ref.label} · ${ref.performer}`
                                : ref.label}
                          </Eyebrow>
                        </a>
                      ))}
                    </div>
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
                      <div className="flex items-center gap-2.5 rounded-control border border-dashed border-ethereal-incense/25 bg-ethereal-parchment/40 px-3 py-2.5">
                        <EyeOff size={15} className="shrink-0 text-ethereal-graphite/60" aria-hidden="true" />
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

                {/* my guidelines */}
                {piece.my_casting && (
                  <GlassCard
                    variant="ethereal"
                    className={cn("bg-ethereal-sage/5", tabVisibility("practice"))}
                    isHoverable={false}
                  >
                    <div className="mb-3 flex items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-ethereal-marble bg-ethereal-alabaster text-ethereal-incense shadow-glass-solid">
                        <User size={14} aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <Eyebrow color="incense">{t("materials.piece.your_guidelines", "Twoje wytyczne")}</Eyebrow>
                        <Text size="sm">
                          <Emphasis>{t("materials.piece.part", "Partia:")}</Emphasis>{" "}
                          {piece.my_casting.voice_line_display || piece.my_casting.voice_line}
                        </Text>
                      </div>
                    </div>
                    {piece.my_casting.notes ? (
                      <div className="rounded-lg border border-ethereal-marble/60 bg-ethereal-marble/40 p-3">
                        <Text size="sm" color="graphite" className="italic">
                          &quot;{piece.my_casting.notes}&quot;
                        </Text>
                      </div>
                    ) : (
                      <Text size="sm" color="graphite" className="italic opacity-70">
                        {t("materials.piece.no_notes", "Dyrygent nie dodał specjalnych uwag.")}
                      </Text>
                    )}
                  </GlassCard>
                )}

                {/* my solos — beside the choir part, each passage on its own */}
                {mySolos.length > 0 && (
                  <GlassCard
                    variant="ethereal"
                    className={cn("bg-ethereal-amethyst/5", tabVisibility("practice"))}
                    isHoverable={false}
                  >
                    <div className="mb-3 flex items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-ethereal-marble bg-ethereal-alabaster text-ethereal-amethyst shadow-glass-solid">
                        <Mic2 size={14} aria-hidden="true" />
                      </div>
                      <Eyebrow color="amethyst">{t("materials.piece.your_solos", "Twoje solówki")}</Eyebrow>
                    </div>
                    <ul className="flex flex-col gap-2">
                      {mySolos.map((solo) => (
                        <li key={solo.id} className="rounded-lg border border-ethereal-marble/60 bg-ethereal-marble/40 p-3">
                          <div className="flex items-start justify-between gap-2">
                            <Text size="sm" weight="medium">
                              {solo.label || t("materials.piece.solo_badge", "Solo")}
                            </Text>
                            {solo.gives_pitch && (
                              <KeyRound
                                size={13}
                                className="mt-0.5 shrink-0 text-ethereal-graphite"
                                aria-label={t("materials.piece_page.gives_pitch", "Ty podajesz ton")}
                              />
                            )}
                          </div>
                          {solo.score_reference && (
                            <Text size="xs" color="muted" className="mt-0.5">
                              {solo.score_reference}
                            </Text>
                          )}
                          {solo.notes && (
                            <Text size="sm" color="graphite" className="mt-1.5 italic">
                              &quot;{solo.notes}&quot;
                            </Text>
                          )}
                        </li>
                      ))}
                    </ul>
                  </GlassCard>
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
        <>
          <ScoreStandModal
            isOpen={openEdition !== null}
            editionId={openEdition?.id ?? null}
            {...scoreStandAccessFor({
              isManager: isManager(user),
              mayMarkForChoir: piece.may_mark_for_choir,
              mayMarkWithConductor: piece.may_mark_with_conductor === true,
            })}
            title={piece.title}
            subtitle={openEdition?.label ?? composerName}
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
          <ProjectScoreBook
            projectId={group.project.id}
            projectTitle={group.project.title}
            isOpen={bookOpen}
            initialOrder={programItem.order}
            {...scoreStandAccessFor({
              isManager: isManager(user),
              mayMarkForChoir:
                group.program.length > 0 && group.program.every((entry) => entry.piece.may_mark_for_choir),
              mayMarkWithConductor:
                group.program.length > 0 && group.program.every((entry) => entry.piece.may_mark_with_conductor === true),
            })}
            pieceSection={(order) => {
              const entry = group.program.find((item) => item.order === order);
              return entry ? (
                <RehearsalSection piece={entry.piece} projectId={group.project.id} canEditPitches={isManager(user)} />
              ) : null;
            }}
            onClose={() => setBookOpen(false)}
          />
        </>
      )}
    </PieceFrame>
  );
};
