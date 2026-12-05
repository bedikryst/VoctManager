/**
 * @file KnowledgeBasePage.tsx
 * @description Biuro → Niezbędnik: the ensemble's documents, their categories
 * and who sees them, kept by the management. Each category is a section of
 * the page (its name in italics, who sees it as a sentence, `Edytuj
 * kategorię` at its right) over its documents as rows, their file (kind and
 * size) and when it last changed as fact columns (`DOCUMENT_COLUMNS`), each
 * in the byline until the row earns its column. A row opens the
 * document (a PDF in the viewer, anything else in a new tab); its menu
 * renames it or moves it to another category (`Edytuj`), downloads it or
 * removes it. A document hidden from singers who see its
 * category says so with a chip, the one case its own roles change anything.
 *
 * The gold is `Dodaj dokument`, or `Nowa kategoria` while there is no category
 * for a document to go into. A singer reads the same documents on their card
 * (`ChoristerHubPage`). Default export for React.lazy route loading.
 * @module features/chorister-hub/KnowledgeBasePage
 */

import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, FilePlus2, FolderPlus, Library, MoreHorizontal, Pencil, Trash2 } from "lucide-react";

import { ConfirmModal } from "@/shared/ui/composites/ConfirmModal";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { ToolbarButton } from "@/shared/ui/composites/ListToolbar";
import { LIST_PAGE_COLUMN } from "@/shared/ui/composites/ListPage";
import { PageHeader } from "@/shared/ui/composites/PageHeader";
import {
  RecordColumnHeads,
  RecordList,
  RecordRow,
  recordActionClass,
  type RecordColumn,
} from "@/shared/ui/composites/RecordList";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import { formatLocalizedDate } from "@/shared/lib/time/intl";

import {
  useCreateCategory,
  useDeleteCategory,
  useDeleteDocument,
  useDocumentCategories,
  useUpdateCategory,
  useUpdateDocument,
  useUploadDocument,
} from "./api/chorister-hub.queries";
import { DocumentPreviewModal } from "./components/modals/DocumentPreviewModal";
import { categoryAudience, isNarrowerThanCategory } from "./knowledge-base/audience";
import { CategoryDialog } from "./knowledge-base/CategoryDialog";
import { DocumentDialog, type EditedDocument } from "./knowledge-base/DocumentDialog";
import { documentFacts, isPdfDocument } from "./knowledge-base/documentFacts";
import type {
  DocumentCategoryCreateDTO,
  DocumentCategoryDTO,
  DocumentFileDTO,
} from "./types/chorister-hub.dto";

/**
 * Plik (kind, size), then Zmieniono. Rungs from a row holding a 14 rem name
 * and the menu: the date stands at 36 rem, the file at 42, so the byline
 * keeps file, date.
 */
const DOCUMENT_COLUMNS: readonly RecordColumn[] = [
  { width: "fact", from: "2xl" },
  { width: "fact", from: "xl" },
];

/** A document's or category's row written before the server answered. */
const isOptimistic = (id: string): boolean => id.startsWith("optimistic-");

type PendingDeletion =
  | { readonly kind: "category"; readonly category: DocumentCategoryDTO }
  | { readonly kind: "document"; readonly categoryId: string; readonly document: DocumentFileDTO };

/**
 * A dialog's target outlives its closing, so the dialog keeps its title and
 * fields while it leaves; `key` gives every opening fresh fields.
 */
interface DialogState<T> {
  readonly isOpen: boolean;
  readonly key: number;
  readonly target: T;
}

const openDocument = (document: DocumentFileDTO, preview: (document: DocumentFileDTO) => void): void => {
  if (isPdfDocument(document)) preview(document);
  else window.open(document.file_url, "_blank", "noopener,noreferrer");
};

export default function KnowledgeBasePage(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const documentHeads = [
    t("knowledge_base.columns.file", "Plik"),
    t("knowledge_base.columns.changed", "Zmieniono"),
  ];
  const { data: categories } = useDocumentCategories();

  const createCategory = useCreateCategory();
  const updateCategory = useUpdateCategory();
  const deleteCategory = useDeleteCategory();
  const uploadDocument = useUploadDocument();
  const deleteDocument = useDeleteDocument();
  const updateDocument = useUpdateDocument();

  const [categoryDialog, setCategoryDialog] = useState<DialogState<DocumentCategoryDTO | null>>({
    isOpen: false,
    key: 0,
    target: null,
  });
  const [documentDialog, setDocumentDialog] = useState<DialogState<string | null>>({
    isOpen: false,
    key: 0,
    target: null,
  });
  const [editDialog, setEditDialog] = useState<DialogState<EditedDocument | null>>({
    isOpen: false,
    key: 0,
    target: null,
  });
  const [previewDocument, setPreviewDocument] = useState<DocumentFileDTO | null>(null);
  const [pendingDeletion, setPendingDeletion] = useState<PendingDeletion | null>(null);

  const hasCategories = categories.length > 0;

  const openCategoryDialog = (category: DocumentCategoryDTO | null): void =>
    setCategoryDialog((current) => ({ isOpen: true, key: current.key + 1, target: category }));
  const closeCategoryDialog = (): void => setCategoryDialog((current) => ({ ...current, isOpen: false }));
  const openDocumentDialog = (categoryId: string | null): void =>
    setDocumentDialog((current) => ({ isOpen: true, key: current.key + 1, target: categoryId }));
  const closeDocumentDialog = (): void => setDocumentDialog((current) => ({ ...current, isOpen: false }));
  const openEditDialog = (edited: EditedDocument): void =>
    setEditDialog((current) => ({ isOpen: true, key: current.key + 1, target: edited }));
  const closeEditDialog = (): void => setEditDialog((current) => ({ ...current, isOpen: false }));

  const submitCategory = (values: DocumentCategoryCreateDTO, editId?: string): void => {
    if (editId) updateCategory.mutate({ id: editId, dto: values }, { onSuccess: closeCategoryDialog });
    else createCategory.mutate(values, { onSuccess: closeCategoryDialog });
  };

  const submitDocument = (categoryId: string, formData: FormData): void =>
    uploadDocument.mutate({ categoryId, formData }, { onSuccess: closeDocumentDialog });

  const confirmDeletion = (): void => {
    if (!pendingDeletion) return;
    const settle = { onSettled: () => setPendingDeletion(null) };
    if (pendingDeletion.kind === "category") deleteCategory.mutate(pendingDeletion.category.id, settle);
    else
      deleteDocument.mutate(
        { categoryId: pendingDeletion.categoryId, documentId: pendingDeletion.document.id },
        settle,
      );
  };

  const deletionCopy = !pendingDeletion
    ? { title: "", description: "" }
    : pendingDeletion.kind === "category"
      ? {
          title: t("chorister_hub.confirm.category_title", "Usunąć kategorię?"),
          description: t(
            "chorister_hub.confirm.category_body",
            "Kategoria „{{name}}” i wszystkie jej dokumenty zostaną usunięte. Tej operacji nie można cofnąć.",
            { name: pendingDeletion.category.name },
          ),
        }
      : {
          title: t("chorister_hub.confirm.document_title", "Usunąć dokument?"),
          description: t(
            "chorister_hub.confirm.document_body",
            "Dokument „{{name}}” zostanie usunięty dla wszystkich. Tej operacji nie można cofnąć.",
            { name: pendingDeletion.document.title },
          ),
        };

  const newCategoryLabel = t("knowledge_base.actions.new_category", "Nowa kategoria");
  const addDocumentLabel = t("knowledge_base.actions.add_document", "Dodaj dokument");

  return (
    <PageTransition className="flex flex-col">
      <div className={LIST_PAGE_COLUMN}>
        <PageHeader
          size="compact"
          title={t("chorister_hub.knowledge_base.title", "Niezbędnik")}
          rightContent={
            <div className="flex items-center gap-2">
              <ToolbarButton
                variant={hasCategories ? "outline" : "primary"}
                icon={<FolderPlus size={16} aria-hidden="true" />}
                label={newCategoryLabel}
                onClick={() => openCategoryDialog(null)}
              />
              {hasCategories && (
                <ToolbarButton
                  variant="primary"
                  icon={<FilePlus2 size={16} aria-hidden="true" />}
                  label={addDocumentLabel}
                  onClick={() => openDocumentDialog(null)}
                />
              )}
            </div>
          }
        />

        {!hasCategories ? (
          <StatePanel
            variant="inline"
            icon={<Library size={24} strokeWidth={1.5} />}
            title={t("knowledge_base.empty.title", "Niezbędnik jest pusty")}
            description={t(
              "knowledge_base.empty.body",
              "Zacznij od kategorii, na przykład regulaminu zespołu, a potem dodaj do niej dokumenty.",
            )}
          />
        ) : (
          <div className="flex flex-col gap-10">
            {categories.map((category) => {
              const audience = categoryAudience(category);
              const headingId = `kb-category-${category.id}`;
              const isPending = isOptimistic(category.id);
              return (
                <section key={category.id} aria-labelledby={headingId}>
                  <SectionLabel
                    id={headingId}
                    count={
                      audience === "everyone"
                        ? t("knowledge_base.audience.everyone", "widzą wszyscy")
                        : t("knowledge_base.audience.management", "widzi tylko kierownictwo")
                    }
                    action={
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isPending}
                        onClick={() => openCategoryDialog(category)}
                      >
                        {t("knowledge_base.actions.edit_category", "Edytuj kategorię")}
                      </Button>
                    }
                    className="mb-1"
                  >
                    {category.name}
                  </SectionLabel>
                  {category.description && (
                    <Text as="p" size="sm" color="muted" className="mb-3 max-w-2xl">
                      {category.description}
                    </Text>
                  )}

                  {category.documents.length === 0 ? (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-y border-hairline py-3">
                      <Text as="span" size="sm" color="muted">
                        {t("knowledge_base.category.empty", "Nie ma tu jeszcze dokumentów.")}
                      </Text>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isPending}
                        onClick={() => openDocumentDialog(category.id)}
                      >
                        {addDocumentLabel}
                      </Button>
                    </div>
                  ) : (
                    <>
                    <RecordColumnHeads
                      columns={DOCUMENT_COLUMNS}
                      headMeta={documentHeads}
                      reserveActions
                    />
                    <RecordList label={category.name} columns={DOCUMENT_COLUMNS}>
                      {category.documents.map((document) => {
                        const isWritten = !isOptimistic(document.id);
                        return (
                          <RecordRow
                            key={document.id}
                            open={
                              isWritten
                                ? { onOpen: () => openDocument(document, setPreviewDocument) }
                                : undefined
                            }
                            title={document.title}
                            voice="name"
                            meta={[
                              documentFacts(document).join(", ") || null,
                              formatLocalizedDate(
                                document.updated_at,
                                { day: "numeric", month: "short", year: "numeric" },
                                i18n.language,
                              ),
                            ]}
                            flags={
                              isNarrowerThanCategory(document, category) ? (
                                <Badge variant="neutral">
                                  {t("knowledge_base.audience.management_choice", "Tylko kierownictwo")}
                                </Badge>
                              ) : undefined
                            }
                            actions={
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    type="button"
                                    variant="icon"
                                    size="icon"
                                    disabled={!isWritten}
                                    aria-label={t("knowledge_base.document.menu", {
                                      title: document.title,
                                      defaultValue: "Więcej: {{title}}",
                                    })}
                                    className={recordActionClass}
                                  >
                                    <MoreHorizontal size={16} aria-hidden="true" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem
                                    icon={<Pencil size={15} strokeWidth={1.75} />}
                                    onSelect={() => openEditDialog({ document, categoryId: category.id })}
                                  >
                                    {t("knowledge_base.document.edit", "Edytuj")}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    icon={<Download size={15} strokeWidth={1.75} />}
                                    onSelect={() => window.open(document.file_url, "_blank", "noopener,noreferrer")}
                                  >
                                    {t("knowledge_base.document.download", "Pobierz")}
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    icon={<Trash2 size={15} strokeWidth={1.75} />}
                                    onSelect={() =>
                                      setPendingDeletion({ kind: "document", categoryId: category.id, document })
                                    }
                                  >
                                    {t("knowledge_base.document.delete", "Usuń…")}
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            }
                          />
                        );
                      })}
                    </RecordList>
                    </>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>

      <CategoryDialog
        key={`category-${categoryDialog.key}`}
        isOpen={categoryDialog.isOpen}
        category={categoryDialog.target}
        nextOrder={categories.reduce((last, category) => Math.max(last, category.order), 0) + 1}
        isPending={createCategory.isPending || updateCategory.isPending}
        onClose={closeCategoryDialog}
        onSubmit={submitCategory}
        onDelete={(category) => {
          closeCategoryDialog();
          setPendingDeletion({ kind: "category", category });
        }}
      />
      <DocumentDialog
        key={`document-${documentDialog.key}`}
        mode="new"
        isOpen={documentDialog.isOpen}
        categories={categories}
        initialCategoryId={documentDialog.target}
        isPending={uploadDocument.isPending}
        onClose={closeDocumentDialog}
        onSubmit={submitDocument}
      />
      {editDialog.target && (
        <DocumentDialog
          key={`edit-${editDialog.key}`}
          mode="edit"
          isOpen={editDialog.isOpen}
          categories={categories}
          edited={editDialog.target}
          isPending={updateDocument.isPending}
          onClose={closeEditDialog}
          onSave={(patch) => {
            const edited = editDialog.target;
            if (!edited) return;
            updateDocument.mutate(
              { categoryId: edited.categoryId, documentId: edited.document.id, patch },
              { onSuccess: closeEditDialog },
            );
          }}
        />
      )}
      <ConfirmModal
        isOpen={pendingDeletion !== null}
        title={deletionCopy.title}
        description={deletionCopy.description}
        onConfirm={confirmDeletion}
        onCancel={() => setPendingDeletion(null)}
        isLoading={deleteCategory.isPending || deleteDocument.isPending}
        confirmText={t("common.actions.delete", "Usuń")}
        cancelText={t("common.cancel", "Anuluj")}
      />
      <DocumentPreviewModal previewDocument={previewDocument} onClose={() => setPreviewDocument(null)} />
    </PageTransition>
  );
}
