/**
 * @file DocumentDialog.tsx
 * @description A new Niezbędnik document, on `SheetDialog`: the category it
 * goes into (the one it was opened from, else the first), the file, a title
 * taken from the file's name until one is typed, a line about it, and, in a
 * category everyone sees, whether the document is the management's alone. A
 * document is never wider than its category, so a management category asks
 * nothing.
 *
 * In `edit` mode the same dialog renames an uploaded document or moves it to
 * another category; the file, its line and its reach stay as uploaded, so
 * only the category and the title are asked.
 * @module features/chorister-hub/knowledge-base/DocumentDialog
 */

import React, { useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Paperclip } from "lucide-react";

import { FormSection } from "@/shared/ui/composites/FormSection";
import { SegmentedTabs, type SegmentedTabItem } from "@/shared/ui/composites/SegmentedTabs";
import { SheetDialog } from "@/shared/ui/composites/SheetDialog";
import { Button } from "@/shared/ui/primitives/Button";
import { Input } from "@/shared/ui/primitives/Input";
import { Select } from "@/shared/ui/primitives/Select";
import { Textarea } from "@/shared/ui/primitives/Textarea";
import { Text } from "@/shared/ui/primitives/typography";

import type { DocumentCategoryDTO, DocumentFileDTO, DocumentUpdateDTO } from "../types/chorister-hub.dto";
import { categoryAudience } from "./audience";
import { formatFileSize } from "./documentFacts";

/** The server's limit (`documents/serializers.py`). */
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const TITLE_MAX_LENGTH = 255;
const DESCRIPTION_MAX_LENGTH = 2000;
const ACCEPTED = ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.png,.jpg,.jpeg";

type DocumentReach = "category" | "management";

/** A file's name without its extension, the title it starts from. */
const titleFromFileName = (fileName: string): string => fileName.replace(/\.[^.]+$/, "").trim();

/** An uploaded document as the dialog edits it: its title and the category it sits in. */
export interface EditedDocument {
  readonly document: DocumentFileDTO;
  readonly categoryId: string;
}

interface DocumentDialogBaseProps {
  readonly isOpen: boolean;
  readonly categories: readonly DocumentCategoryDTO[];
  readonly isPending: boolean;
  readonly onClose: () => void;
}

type DocumentDialogProps = DocumentDialogBaseProps &
  (
    | {
        readonly mode: "new";
        /** The category the dialog opens on; the first one otherwise. */
        readonly initialCategoryId: string | null;
        readonly onSubmit: (categoryId: string, formData: FormData) => void;
      }
    | {
        readonly mode: "edit";
        readonly edited: EditedDocument;
        readonly onSave: (patch: DocumentUpdateDTO) => void;
      }
  );

export const DocumentDialog = (props: DocumentDialogProps): React.JSX.Element => {
  const { isOpen, categories, isPending, onClose } = props;
  const { t } = useTranslation();
  const formId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isEdit = props.mode === "edit";
  const startCategoryId = props.mode === "edit" ? props.edited.categoryId : props.initialCategoryId;
  const startTitle = props.mode === "edit" ? props.edited.document.title : "";
  const [categoryId, setCategoryId] = useState(startCategoryId ?? categories[0]?.id ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [title, setTitle] = useState(startTitle);
  const [isTitleTyped, setTitleTyped] = useState(isEdit);
  const [description, setDescription] = useState("");
  const [reach, setReach] = useState<DocumentReach>("category");

  const category = categories.find((candidate) => candidate.id === categoryId) ?? null;
  const asksReach = category !== null && categoryAudience(category) === "everyone";

  const reaches: readonly SegmentedTabItem<DocumentReach>[] = [
    { id: "category", label: t("knowledge_base.document_dialog.reach_category", "Jak kategoria") },
    { id: "management", label: t("knowledge_base.audience.management_choice", "Tylko kierownictwo") },
  ];

  const pickFile = (event: ChangeEvent<HTMLInputElement>): void => {
    const picked = event.target.files?.[0] ?? null;
    if (picked && picked.size > MAX_FILE_BYTES) {
      setFile(null);
      setFileError(t("knowledge_base.document_dialog.too_large", "Plik jest większy niż 50 MB."));
      return;
    }
    setFile(picked);
    setFileError(null);
    if (picked && !isTitleTyped) setTitle(titleFromFileName(picked.name));
  };

  const isChanged = props.mode === "edit" && (title.trim() !== startTitle || categoryId !== startCategoryId);

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (props.mode === "edit") {
      if (!category || !title.trim() || !isChanged || isPending) return;
      props.onSave({
        ...(title.trim() !== startTitle ? { title: title.trim() } : {}),
        ...(categoryId !== startCategoryId ? { category_id: categoryId } : {}),
      });
      return;
    }
    if (!category || !file || !title.trim() || isPending) return;
    const formData = new FormData();
    formData.append("title", title.trim());
    formData.append("description", description.trim());
    formData.append("order", String(category.documents.length + 1));
    // No roles of its own: the document is seen as its category is.
    if (asksReach && reach === "management") formData.append("allowed_roles", "MANAGER");
    formData.append("file", file);
    props.onSubmit(category.id, formData);
  };

  return (
    <SheetDialog
      isOpen={isOpen}
      onClose={onClose}
      isDirty={isEdit ? isChanged : file !== null || description.trim() !== ""}
      isBusy={isPending}
      title={
        isEdit
          ? t("knowledge_base.document_dialog.edit_title", "Edytuj dokument")
          : t("knowledge_base.document_dialog.title", "Nowy dokument")
      }
      footer={
        <>
          <Button type="button" variant="ghost" casing="sentence" disabled={isPending} onClick={onClose}>
            {t("common.actions.cancel", "Anuluj")}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            casing="sentence"
            isLoading={isPending}
            disabled={!category || !title.trim() || (isEdit ? !isChanged : !file)}
          >
            {isEdit
              ? t("common.actions.save", "Zapisz")
              : t("knowledge_base.document_dialog.submit", "Dodaj dokument")}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-6">
        <Select
          label={t("knowledge_base.document_dialog.category", "Kategoria")}
          value={categoryId}
          onValueChange={setCategoryId}
          options={categories.map((candidate) => ({ value: candidate.id, label: candidate.name }))}
          disabled={isPending}
        />

        {!isEdit && (
        <FormSection heading={t("knowledge_base.document_dialog.file", "Plik")}>
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={pickFile}
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button
              type="button"
              variant="outline"
              casing="sentence"
              leftIcon={<Paperclip size={15} aria-hidden="true" />}
              onClick={() => fileInputRef.current?.click()}
              disabled={isPending}
            >
              {file
                ? t("knowledge_base.document_dialog.file_change", "Wybierz inny")
                : t("knowledge_base.document_dialog.file_pick", "Wybierz plik")}
            </Button>
            <Text as="span" size="sm" color={file ? "default" : "muted"} className="min-w-0 wrap-break-word">
              {file
                ? `${file.name}, ${formatFileSize(file.size)}`
                : t("knowledge_base.document_dialog.file_hint", "PDF, dokument, arkusz lub zdjęcie, do 50 MB.")}
            </Text>
          </div>
          {fileError && (
            <Text as="p" size="sm" color="crimson" role="alert" className="mt-2">
              {fileError}
            </Text>
          )}
        </FormSection>
        )}

        <Input
          name="title"
          label={t("knowledge_base.document_dialog.title_label", "Tytuł")}
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            setTitleTyped(true);
          }}
          maxLength={TITLE_MAX_LENGTH}
          autoComplete="off"
          required
          disabled={isPending}
        />
        {!isEdit && (
        <Textarea
          name="description"
          label={t("knowledge_base.document_dialog.description", "Opis")}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          maxLength={DESCRIPTION_MAX_LENGTH}
          rows={2}
          disabled={isPending}
        />
        )}

        {asksReach && !isEdit && (
          <FormSection heading={t("knowledge_base.document_dialog.reach", "Kto go widzi")}>
            <SegmentedTabs
              items={reaches}
              value={reach}
              onChange={setReach}
              ariaLabel={t("knowledge_base.document_dialog.reach", "Kto go widzi")}
            />
          </FormSection>
        )}
      </form>
    </SheetDialog>
  );
};
