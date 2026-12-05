/**
 * @file ScoreBookView.tsx
 * @description Program → Książka nutowa: the book, its copies, its contents.
 * One sentence opens the page with the book's state, and the head's build act
 * is gold only while that state asks for a build (none, stale, stalled,
 * failed). A second sentence says what the book will be, its last word
 * opening the settings. `Egzemplarze` lists every copy the stored book can
 * hand out as a row of its own: the row previews that copy and its action
 * downloads it, so nothing acts on a selection the eye has to look up; the
 * choir's row carries the one control that changes what singers receive.
 * `Utwory w książce` is the book's table of contents, each row opening that
 * piece's panel. The hand-uploaded book and the deletion live in the head's
 * `⋯`, beside the settings.
 * @module features/projects/components/ScoreBookView
 */

import { MODERATE_BPM } from "@/shared/lib/music/tempoFromMarking";
import React, { useEffect, useRef, useState } from "react";
import { isAxiosError } from "axios";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileUp, MoreHorizontal, Settings2, Trash2 } from "lucide-react";

import { NotifyChoirButton } from "@/features/annotations";
import { toastApiError } from "@/shared/api/errors";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { ConfirmModal } from "@/shared/ui/composites/ConfirmModal";
import { PdfViewerModal } from "@/shared/ui/composites/PdfViewerModal";
import { RecordGroup, RecordRow, recordActionClass, type RecordColumn } from "@/shared/ui/composites/RecordList";
import { Badge } from "@/shared/ui/primitives/Badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { Button } from "@/shared/ui/primitives/Button";
import { Select } from "@/shared/ui/primitives/Select";
import { Text } from "@/shared/ui/primitives/typography";

import { projectKeys } from "../api/project.query-keys";
import { ProjectService } from "../api/project.service";
import type {
  CardElement,
  ScoreBookMap,
  ScoreMarkLayer,
  ScorePackageConfig,
  ScorePackageItem,
  ScorePackageState,
} from "../api/project.service";
import {
  useGenerateScorePackage,
  useScoreBookFile,
  useScorePackageState,
  useUpdateScorePackageConfig,
  useUpdateScorePackageItem,
} from "../api/project.score-package";
import {
  bookCopyAudiences,
  bookCopyFileName,
  bookCopyKeySuffix,
  bookCopyLayers,
  type BookCopyAudience,
} from "../api/project.score-marks";
import { projectHubPath } from "../lib/projectHubRoutes";
import { sourceNumberingOff } from "../lib/sourceFolios";
import { EditionFolioPreview } from "./EditionFolioPreview";
import { ScoreBookPiecePanel } from "./ScoreBookPiecePanel";
import { ScoreBookSettingsPanel } from "./ScoreBookSettingsPanel";
import { SectionHeadActions } from "./SectionHeadActions";

interface ScoreBookViewProps {
  readonly projectId: string;
  readonly projectTitle: string;
  /** False once the project is over or called off: there is no cast to tell. */
  readonly canNotifyChoir: boolean;
}

interface PiecePreview {
  readonly item: ScorePackageItem;
  readonly mode: "card" | "edition";
  /** The edition preview opens with its folio tools out. */
  readonly review?: boolean;
}

/** The link closing a sentence, as in the programme's. */
const INLINE_ACT =
  "rounded-chip text-ethereal-ink underline decoration-hairline-strong underline-offset-4 focus-ring";

/** The head's acts share one height, as Program's and Obsada's. */
const HEAD_ACT = "h-11 flex-1 md:h-10 md:flex-none md:py-0";

/** The choir copy's marks control: the two values of `include_markings`. */
const MARKS_ON = "shared";
const MARKS_OFF = "none";

/** The copies' one column: the choir's marks control. */
const COPY_COLUMNS: readonly RecordColumn[] = [{ width: "2xl", align: "start", control: true, compact: "stack" }];

/** The contents' columns, in a row's `meta` order: the edition, the pages in the book, the range taken. */
const CONTENTS_COLUMNS: readonly RecordColumn[] = [
  { width: "2xl", align: "start", from: "lg" },
  { width: "md", compact: "stack" },
  { width: "lg", from: "6xl" },
];

const sanitizeFilename = (title: string): string =>
  title
    .replace(/[^\p{L}\p{N} _-]/gu, "")
    .trim()
    .replace(/\s+/g, "_") || "ksiazka";

/** A book read before the census existed, or a package with no book. */
const NO_BOOK_MARKS: ScorePackageState["book_marks"] = { map_available: false, legacy_ink: false, layers: {} };

/** The pages a programme item fills, in the book's printed numbers where it prints them. */
const bookPagesOf = (map: ScoreBookMap | undefined, itemId: string): { from: number; to: number } | null => {
  const span = map?.items.find((entry) => entry.id === itemId);
  if (!span) return null;
  const labels = map?.labels ?? [];
  if (labels.length === 0) return { from: span.first_page, to: span.last_page };
  const folios = labels
    .slice(span.first_page - 1, span.last_page)
    .map((label) => label.folio)
    .filter((folio): folio is number => folio !== null);
  return folios.length > 0
    ? { from: folios[0], to: folios[folios.length - 1] }
    : { from: span.first_page, to: span.last_page };
};

export function ScoreBookView({ projectId, projectTitle, canNotifyChoir }: ScoreBookViewProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { data: state, isLoading } = useScorePackageState(projectId);
  const generate = useGenerateScorePackage(projectId);
  const updateItem = useUpdateScorePackageItem(projectId);
  const updateConfig = useUpdateScorePackageConfig(projectId);
  const bookFile = useScoreBookFile(projectId);
  const fileInput = useRef<HTMLInputElement>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [openItemId, setOpenItemId] = useState<string | null>(null);
  const [piecePreview, setPiecePreview] = useState<PiecePreview | null>(null);
  const [copyPreview, setCopyPreview] = useState<BookCopyAudience | null>(null);
  const [isDeleteAsked, setDeleteAsked] = useState(false);
  // The copy whose marks the server could not place: nothing was handed out,
  // and the clean copy is offered by name rather than substituted.
  const [failedCopy, setFailedCopy] = useState<BookCopyAudience | null>(null);

  const config = state?.config ?? null;
  const setField = <K extends keyof ScorePackageConfig>(key: K, value: ScorePackageConfig[K]): void =>
    updateConfig.mutate({ [key]: value } as Partial<ScorePackageConfig>);

  const isStalled = state?.build_stalled ?? false;
  const isFailed = state?.status === "FAIL";
  const isBuilding = (state?.status === "QUED" || state?.status === "BLDG") && !isStalled;
  const busy = isBuilding || generate.isPending;
  const hasProgram = (state?.total_pieces ?? 0) > 0;
  const hasBook = Boolean(state && state.status === "RDY" && state.has_pdf);
  const isManual = Boolean(state?.is_manual_upload);

  const map = useQuery({
    queryKey: projectKeys.scorePackage.map(projectId),
    queryFn: () => ProjectService.getScoreMap(projectId),
    enabled: hasBook && !isManual,
  });

  // A build that turns ready moves the book across the hub: the project's
  // stored file, its page map, and the stand that reads both.
  const previousStatus = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (previousStatus.current && previousStatus.current !== "RDY" && state?.status === "RDY") {
      void queryClient.invalidateQueries({ queryKey: projectKeys.projects.details(projectId) });
      void queryClient.invalidateQueries({ queryKey: projectKeys.projects.all });
      void queryClient.invalidateQueries({ queryKey: projectKeys.scorePackage.map(projectId) });
    }
    previousStatus.current = state?.status;
  }, [state?.status, projectId, queryClient]);

  // Seconds since the build was asked for, so the sentence reads as progress.
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!busy) {
      setElapsed(0);
      return;
    }
    const startedAt = Date.now();
    const id = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, [busy]);

  useEffect(() => setFailedCopy(null), [state?.generated_at, config?.include_markings]);

  const bookMarks = state?.book_marks ?? NO_BOOK_MARKS;
  const includeMarkings = config?.include_markings ?? false;
  const audiences = bookCopyAudiences(bookMarks);
  const sharedOnBook = bookMarks.layers.shared?.marks ?? 0;
  const fileStem = sanitizeFilename(projectTitle);
  const layersOf = (audience: BookCopyAudience): ScoreMarkLayer[] =>
    bookCopyLayers(audience, includeMarkings, bookMarks);

  const download = async (audience: BookCopyAudience): Promise<void> => {
    const layers = layersOf(audience);
    try {
      const blob = await ProjectService.fetchScorePdfBlob(projectId, layers);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = bookCopyFileName(fileStem, layers, t);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 409) {
        setFailedCopy(audience);
        return;
      }
      toastApiError(error);
    }
  };

  if (isLoading && !state) return <EtherealLoader fullHeight={false} />;
  if (!state) return <></>;

  const dayOf = (iso: string | null): string =>
    iso ? new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "long" }).format(new Date(iso)) : "";
  const versionNamed = state.build_version > 0;

  // ── The state sentence ──────────────────────────────────────────────────
  const stateSentence = ((): { text: string; crimson: boolean } => {
    if (busy) {
      return {
        text:
          state.status === "QUED"
            ? t("projects.score_book.state.queued", "Książka czeka w kolejce do złożenia…")
            : elapsed >= 1
              ? t("projects.score_book.state.building_for", "Składam książkę… {{s}} s", { s: elapsed })
              : t("projects.score_book.state.building", "Składam książkę…"),
        crimson: false,
      };
    }
    if (isStalled) {
      return {
        text: t("projects.score_book.state.stalled", "Składanie przerwał serwer. Złóż książkę ponownie; nic nie zostało utracone."),
        crimson: true,
      };
    }
    if (isFailed) {
      return {
        text: state.error
          ? t("projects.score_book.state.failed_because", "Składanie się nie powiodło: {{error}}", { error: state.error })
          : t("projects.score_book.state.failed", "Składanie się nie powiodło."),
        crimson: true,
      };
    }
    if (!hasProgram) {
      return { text: t("projects.score_book.state.empty", "Program jest pusty, więc książki nie ma z czego złożyć."), crimson: false };
    }
    if (!hasBook) return { text: t("projects.score_book.state.none", "Książki jeszcze nie ma."), crimson: false };
    if (isManual) {
      return {
        text: t("projects.score_book.state.manual", "To plik wgrany ręcznie: śpiewacy dostają go bez oznaczeń z aplikacji."),
        crimson: false,
      };
    }
    const date = dayOf(state.generated_at);
    if (state.book_withheld_from_choir) {
      return {
        text: t(
          "projects.score_book.state.withheld",
          "Ta książka ma jeszcze strony utworu, który stał się instrumentalny: śpiewacy jej nie otworzą, dopóki nie złożysz jej ponownie.",
        ),
        crimson: false,
      };
    }
    if (state.is_stale) {
      return {
        text: versionNamed
          ? t("projects.score_book.state.stale", "Program zmienił się po wersji {{version}} z {{date}} i ta książka go nie zawiera.", {
              version: state.build_version,
              date,
            })
          : t("projects.score_book.state.stale_unversioned", "Program zmienił się po złożeniu tej książki i ona go nie zawiera."),
        crimson: false,
      };
    }
    const pages = t("projects.score_book.state.pages", { count: state.page_count ?? 0 });
    const bound = t("projects.score_book.state.bound", { count: state.total_pieces, bound: state.bindable_pieces });
    return {
      text: versionNamed
        ? t("projects.score_book.state.ready", "Wersja {{version}} z {{date}}: {{pages}}, {{bound}}.", {
            version: state.build_version,
            date,
            pages,
            bound,
          })
        : t("projects.score_book.state.ready_unversioned", "Książka z {{date}}: {{pages}}, {{bound}}.", { date, pages, bound }),
      crimson: false,
    };
  })();

  // A build is the page's main act while the state asks for one.
  const buildIsPrimary = !busy && (!state.has_pdf || state.is_stale || isStalled || isFailed);
  const pendingMarks = state.items.reduce((sum, item) => sum + item.markings.pending_rebuild, 0);

  // ── What the book will be ───────────────────────────────────────────────
  const settingsSentence = ((): string => {
    if (!config) return "";
    const elementLabel = (element: CardElement): string =>
      t(`projects.score_package.elements.${element}`, element).toLocaleLowerCase();
    const parts = [
      config.density_mode === "MASS"
        ? t("projects.score_book.settings.sentence.mass", "Układ mszalny")
        : t("projects.score_book.settings.sentence.concert", "Układ koncertowy"),
      config.include_title_page && config.include_toc
        ? t("projects.score_book.settings.sentence.title_toc", "strona tytułowa i spis treści")
        : config.include_title_page
          ? t("projects.score_book.settings.sentence.title", "strona tytułowa")
          : config.include_toc
            ? t("projects.score_book.settings.sentence.toc", "spis treści")
            : t("projects.score_book.settings.sentence.no_front", "bez strony tytułowej i spisu treści"),
      config.include_cards && config.card_default_elements.length > 0
        ? t("projects.score_book.settings.sentence.cards", "karta przed każdym utworem ({{elements}})", {
            elements: config.card_default_elements.map(elementLabel).join(", "),
          })
        : t("projects.score_book.settings.sentence.no_cards", "bez kart przed utworami"),
      ...(config.include_cards && config.card_default_elements.includes("translation")
        ? [t(`projects.score_book.settings.sentence.translation.${config.translation_language}`, config.translation_language)]
        : []),
    ];
    return `${parts.join(", ")}.`;
  })();

  // ── The copies ──────────────────────────────────────────────────────────
  const audienceLabels: Record<BookCopyAudience, string> = {
    choir: t("projects.score_copy.audience.choir", "Dla chóru"),
    clean: t("projects.score_copy.audience.clean", "Czysty"),
    conductor: t("projects.score_copy.audience.conductor", "Dyrygencki"),
    leader: t("projects.score_copy.audience.leader", "Dla prowadzącego"),
  };
  // The choir's marks are a choice only where the book can carry them and the
  // choir has some on it.
  const choirMarksChoice = bookMarks.map_available && !bookMarks.legacy_ink && sharedOnBook > 0;
  const bylineOf = (audience: BookCopyAudience): string => {
    switch (audience) {
      case "choir":
        if (choirMarksChoice || !bookMarks.map_available) {
          return t("projects.score_book.copy.choir", "dostają śpiewacy");
        }
        return bookMarks.legacy_ink
          ? t("projects.score_book.copy.choir_legacy", "dostają śpiewacy, z oznaczeniami wpisanymi przy składaniu")
          : t("projects.score_book.copy.choir_clean", "dostają śpiewacy, bez oznaczeń");
      case "clean":
        return t("projects.score_book.copy.clean", "same nuty, bez żadnych oznaczeń");
      case "conductor":
        return t("projects.score_book.copy.conductor", "dla Ciebie, z oznaczeniami chóru i Twoimi ({{n}})", {
          n: bookMarks.layers.conductor?.marks ?? 0,
        });
      case "leader":
        return t("projects.score_book.copy.leader", "dla prowadzącego próbę, z oznaczeniami chóru i jego ({{n}})", {
          n: bookMarks.layers.leader?.marks ?? 0,
        });
    }
  };

  // ── The contents ────────────────────────────────────────────────────────
  const flagsOf = (item: ScorePackageItem): string[] => [
    ...(!item.has_pdf ? [t("projects.score_book.flag.no_score", "brak nut: strona zastępcza")] : []),
    ...(item.copies_shortfall
      ? [
          t("projects.score_book.flag.copies", "za mało egzemplarzy ({{copies}} na {{cast}})", {
            copies: item.copies_shortfall.copies_owned,
            cast: item.copies_shortfall.cast_size,
          }),
        ]
      : []),
    ...(item.has_pdf && item.suggested_start != null && (item.pdf_page_start ?? 1) !== item.suggested_start
      ? [t("projects.score_book.flag.check_pages", "sprawdź strony")]
      : []),
    ...(item.markings.status === "wrong_edition" || item.markings.status === "partial"
      ? [t("projects.score_book.flag.marks_lost", "oznaczenia poza książką")]
      : item.markings.status === "pending"
        ? [t("projects.score_book.flag.marks_pending", "oznaczenia po ponownym złożeniu")]
        : []),
  ];
  const rangeOf = (item: ScorePackageItem): string | null => {
    if (!item.has_pdf) return null;
    if (item.pdf_page_start == null && item.pdf_page_end == null) {
      return t("projects.score_package.item.full_range", "całość");
    }
    return t("projects.score_book.contents.edition_range", "s. {{from}}–{{to}} wydania", {
      from: item.pdf_page_start ?? 1,
      to: item.pdf_page_end ?? item.edition_page_count ?? "",
    });
  };
  const pagesLabel = (item: ScorePackageItem): string | null => {
    const pages = bookPagesOf(map.data, item.id);
    if (!pages) return null;
    return pages.from === pages.to
      ? t("projects.score_book.contents.page", "s. {{n}}", { n: pages.from })
      : t("projects.score_package.item.range", "s. {{from}}–{{to}}", { from: pages.from, to: pages.to });
  };

  const openItem = state.items.find((item) => item.id === openItemId) ?? null;

  return (
    <>
      <SectionHeadActions>
        <Button
          variant={buildIsPrimary ? "primary" : "outline"}
          className={HEAD_ACT}
          isLoading={busy}
          disabled={busy || !hasProgram || state.bindable_pieces === 0}
          onClick={() => generate.mutate(undefined)}
        >
          {state.has_pdf && !isManual
            ? t("projects.score_book.act.rebuild", "Złóż ponownie")
            : t("projects.score_book.act.build", "Złóż książkę")}
        </Button>
        {/* On a phone the build and the `⋯` keep the first line, and the
            notice, the longest label, takes a line of its own under them. */}
        {canNotifyChoir && (
          <NotifyChoirButton
            projectId={projectId}
            surface="head"
            className={`${HEAD_ACT} max-md:order-last max-md:basis-full`}
          />
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="icon"
              size="icon"
              className={recordActionClass}
              aria-label={t("projects.score_book.act.more", "Więcej: książka nutowa")}
            >
              <MoreHorizontal size={16} aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem icon={<Settings2 size={16} />} onSelect={() => setSettingsOpen(true)}>
              {t("projects.score_book.settings.title", "Ustawienia książki")}
            </DropdownMenuItem>
            <DropdownMenuItem
              icon={<FileUp size={16} />}
              description={t("projects.score_book.act.upload_desc", "Książka złożona poza aplikacją, zamiast tej.")}
              onSelect={() => fileInput.current?.click()}
            >
              {state.has_pdf
                ? t("projects.score_book.act.upload_other", "Wgraj inny PDF")
                : t("projects.score_book.act.upload", "Wgraj własny PDF")}
            </DropdownMenuItem>
            {state.has_pdf && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem destructive icon={<Trash2 size={16} />} onSelect={() => setDeleteAsked(true)}>
                  {t("projects.score_book.act.delete", "Usuń książkę")}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </SectionHeadActions>

      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Cleared, so the same file can be chosen again after a deletion.
          event.target.value = "";
          if (file) bookFile.upload.mutate(file);
        }}
      />

      <div className="flex max-w-3xl flex-col gap-2">
        <Text as="p" size="md" color={stateSentence.crimson ? "crimson" : "graphite"} role="status">
          {stateSentence.text}{" "}
          {!hasProgram && (
            <Link to={projectHubPath(projectId, "program")} className={INLINE_ACT}>
              {t("projects.score_book.state.add_pieces", "Dodaj utwory")}
            </Link>
          )}
        </Text>
        {busy && (
          <Text as="p" size="sm" color="muted">
            {t("projects.score_book.state.build_hint", "Przy dużym programie składanie trwa kilkadziesiąt sekund.")}
          </Text>
        )}
        {hasBook && state.is_distributed && (state.is_stale || isStalled) && (
          <Text as="p" size="sm" color="muted">
            {t(
              "projects.score_book.state.distributed",
              "Tę wersję pobrali już śpiewacy. Ponowne złożenie ją zastąpi, a numery stron w ich egzemplarzach mogą się zmienić.",
            )}
          </Text>
        )}
        {hasBook && bookMarks.legacy_ink && (
          <Text as="p" size="sm" color="default">
            {t(
              "projects.score_copy.legacy_ink",
              "Ta książka ma oznaczenia dla chóru wpisane na stałe przy składaniu, w stanie z tamtej chwili. Nie ma czystego egzemplarza, a nowsze oznaczenia nie trafią do pobrań. Złóż ją ponownie.",
            )}
          </Text>
        )}
        {hasBook && pendingMarks > 0 && (
          <Text as="p" size="sm" color="default">
            {t(
              "projects.score_book.state.pending_marks",
              "Oznaczenia dla chóru ({{n}}) są na stronach, których ta książka jeszcze nie ma, i trafią do egzemplarzy po ponownym złożeniu.",
              { n: pendingMarks },
            )}
          </Text>
        )}
        {config && hasProgram && (
          <Text as="p" size="md" color="graphite" className="mt-2">
            {settingsSentence}{" "}
            <button type="button" className={INLINE_ACT} onClick={() => setSettingsOpen(true)}>
              {t("projects.score_book.settings.link", "Ustawienia")}
            </button>
          </Text>
        )}
      </div>

      {hasBook && (
        <div className="mt-6">
          <RecordGroup
            label={t("projects.score_book.copies.heading", "Egzemplarze")}
            columns={COPY_COLUMNS}
            reserveActions
          >
            {audiences.map((audience) => (
              <RecordRow
                key={audience}
                open={{ onOpen: () => setCopyPreview(audience) }}
                title={audienceLabels[audience]}
                voice="name"
                facts={[bylineOf(audience)]}
                meta={[
                  audience === "choir" && choirMarksChoice && config ? (
                    <Select
                      size="sm"
                      className="w-full"
                      value={config.include_markings ? MARKS_ON : MARKS_OFF}
                      onValueChange={(next) => setField("include_markings", next === MARKS_ON)}
                      options={[
                        {
                          value: MARKS_ON,
                          label: t("projects.score_book.copy.marks_on", "z oznaczeniami chóru ({{n}})", { n: sharedOnBook }),
                        },
                        { value: MARKS_OFF, label: t("projects.score_book.copy.marks_off", "bez oznaczeń") },
                      ]}
                      ariaLabel={t("projects.score_book.copy.marks_aria", "Oznaczenia w egzemplarzu dla chóru")}
                    />
                  ) : null,
                ]}
                actions={
                  <Button
                    variant="icon"
                    size="icon"
                    className={recordActionClass}
                    aria-label={t("projects.score_book.copy.download", "Pobierz: {{copy}}", { copy: audienceLabels[audience] })}
                    title={t("projects.score_book.copy.download", "Pobierz: {{copy}}", { copy: audienceLabels[audience] })}
                    onClick={() => void download(audience)}
                  >
                    <Download size={16} aria-hidden="true" />
                  </Button>
                }
              />
            ))}
          </RecordGroup>
          {choirMarksChoice && state.is_distributed && (
            <Text as="p" size="sm" color="muted" className="mt-2 max-w-3xl">
              {t(
                "projects.score_copy.choir_switch_hint",
                "Zmiana działa od następnego pobrania. Kto pobrał książkę wcześniej, musi pobrać ją ponownie.",
              )}
            </Text>
          )}
          {failedCopy && (
            <div className="mt-2 flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-1.5">
              <Text as="p" size="sm" color="crimson">
                {t(
                  "projects.score_copy.render_failed",
                  "Nie udało się umieścić oznaczeń w tym egzemplarzu, więc nic nie zostało pobrane. Złóż książkę ponownie albo pobierz czysty egzemplarz.",
                )}
              </Text>
              {audiences.includes("clean") && (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<Download size={14} aria-hidden="true" />}
                  onClick={() => void download("clean")}
                >
                  {t("projects.score_copy.download_clean", "Pobierz czysty egzemplarz")}
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {state.items.length > 0 && (
        <div className="mt-6">
          <RecordGroup label={t("projects.score_book.contents.heading", "Utwory w książce")} columns={CONTENTS_COLUMNS}>
            {state.items.map((item) => {
              const edition = item.editions.find((option) => option.id === item.selected_edition_id) ?? null;
              const flags = flagsOf(item);
              return (
                <RecordRow
                  key={item.id}
                  open={{ onOpen: () => setOpenItemId(item.id) }}
                  title={item.title}
                  voice="work"
                  leading={
                    <Text as="span" size="sm" color="muted" className="w-7 text-right tabular-nums">
                      {item.is_encore ? t("projects.index.encore", "bis") : item.order}
                    </Text>
                  }
                  flags={
                    flags.length > 0 ? (
                      <>
                        {flags.map((flag) => (
                          <Badge key={flag} variant="ink">
                            {flag}
                          </Badge>
                        ))}
                      </>
                    ) : null
                  }
                  facts={[item.composer]}
                  meta={[
                    edition ? (
                      <Text as="span" size="sm" color="graphite" className="truncate">
                        {edition.label}
                      </Text>
                    ) : null,
                    pagesLabel(item),
                    rangeOf(item),
                  ]}
                />
              );
            })}
          </RecordGroup>
          {state.instrumental_pieces.length > 0 && (
            <Text as="p" size="sm" color="muted" className="mt-3 max-w-3xl">
              {t("projects.score_package.instrumental_hint", "Poza książką, bo grają tylko instrumentaliści: {{titles}}", {
                titles: state.instrumental_pieces.join(", "),
              })}
            </Text>
          )}
        </div>
      )}

      {config && (
        <ScoreBookSettingsPanel
          isOpen={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          config={config}
          cardElements={state.card_elements}
          setField={setField}
        />
      )}

      <ScoreBookPiecePanel
        projectId={projectId}
        item={openItem}
        cardElements={state.card_elements}
        onPatch={(item, patch) => updateItem.mutate({ itemId: item.id, patch })}
        onPreviewCard={(item) => setPiecePreview({ item, mode: "card" })}
        onPreviewEdition={(item, review) => setPiecePreview({ item, mode: "edition", review })}
        numberingOff={openItem && config ? sourceNumberingOff(openItem, config) : null}
        concertCards={config?.density_mode !== "MASS"}
        onClose={() => setOpenItemId(null)}
      />

      {piecePreview?.mode === "edition" && piecePreview.item.selected_edition_id && (
        <EditionFolioPreview
          key={piecePreview.item.selected_edition_id}
          edition={piecePreview.item.selected_edition_id}
          project={projectId}
          title={piecePreview.item.title}
          startEditing={piecePreview.review}
          numberingOff={config ? sourceNumberingOff(piecePreview.item, config) : null}
          close={() => setPiecePreview(null)}
        />
      )}
      <PdfViewerModal
        isOpen={piecePreview?.mode === "card"}
        title={piecePreview?.item.title ?? ""}
        subtitle={t("projects.score_package.item.preview_card", "Podgląd karty")}
        fetchBlob={
          piecePreview?.mode === "card"
            ? () => ProjectService.fetchScorePackageCardPreviewBlob(projectId, piecePreview.item.id)
            : null
        }
        docKey={piecePreview?.mode === "card" ? `card-${piecePreview.item.id}` : undefined}
        volatile
        onClose={() => setPiecePreview(null)}
      />

      {/* The preview is the copy its row names, byte for byte what its download
          hands out, under the same file name, fetched again on every open: the
          marks composed into it are often minutes old. */}
      <PdfViewerModal
        isOpen={copyPreview !== null}
        tempo={MODERATE_BPM}
        title={projectTitle}
        subtitle={copyPreview ? audienceLabels[copyPreview] : undefined}
        fileName={copyPreview ? bookCopyFileName(fileStem, layersOf(copyPreview), t) : undefined}
        fetchBlob={
          copyPreview
            ? async () => {
                try {
                  return await ProjectService.fetchScorePdfBlob(projectId, layersOf(copyPreview));
                } catch (error) {
                  if (isAxiosError(error) && error.response?.status === 409) setFailedCopy(copyPreview);
                  throw error;
                }
              }
            : null
        }
        docKey={
          copyPreview
            ? `book-${projectId}-${state.build_version}-${state.generated_at ?? ""}${bookCopyKeySuffix(layersOf(copyPreview))}`
            : undefined
        }
        volatile
        onClose={() => setCopyPreview(null)}
      />

      <ConfirmModal
        isOpen={isDeleteAsked}
        isDestructive
        title={t("projects.score_book.delete.title", "Usunąć książkę nutową?")}
        description={
          state.is_distributed
            ? t(
                "projects.score_book.delete.distributed",
                "Śpiewacy, którzy ją pobrali, zachowają swoje egzemplarze, ale w aplikacji książki nie będzie, dopóki nie złożysz nowej.",
              )
            : t("projects.score_book.delete.body", "Książki nie będzie, dopóki nie złożysz nowej albo nie wgrasz pliku.")
        }
        confirmText={t("projects.score_book.delete.confirm", "Usuń książkę")}
        isLoading={bookFile.remove.isPending}
        onConfirm={() => bookFile.remove.mutate(undefined, { onSettled: () => setDeleteAsked(false) })}
        onCancel={() => setDeleteAsked(false)}
      />
    </>
  );
}
