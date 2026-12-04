/**
 * @file CategoryDialog.tsx
 * @description A Niezbędnik category, new or edited, on `SheetDialog`: its
 * name, a line about what it holds, its glyph (a singer's card draws it) and
 * who sees it. Removing the category is the edit's quiet act at the footer's
 * left; the page asks before it removes anything.
 * @module features/chorister-hub/knowledge-base/CategoryDialog
 */

import React, { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/shared/lib/utils";
import { FormSection } from "@/shared/ui/composites/FormSection";
import { SegmentedTabs, type SegmentedTabItem } from "@/shared/ui/composites/SegmentedTabs";
import { SheetDialog } from "@/shared/ui/composites/SheetDialog";
import { Button } from "@/shared/ui/primitives/Button";
import { Input } from "@/shared/ui/primitives/Input";
import { Textarea } from "@/shared/ui/primitives/Textarea";
import { Tooltip } from "@/shared/ui/primitives/Tooltip";

import type { DocumentCategoryCreateDTO, DocumentCategoryDTO, DocumentIconKey } from "../types/chorister-hub.dto";
import { categoryAudience, categoryRoles, type Audience } from "./audience";
import { CATEGORY_ICONS, CATEGORY_ICON_KEYS, CATEGORY_ICON_WORDS } from "./categoryIcons";

/** `DocumentCategory.name`'s column width on the server. */
const NAME_MAX_LENGTH = 120;
const DESCRIPTION_MAX_LENGTH = 2000;

interface CategoryDialogProps {
  readonly isOpen: boolean;
  /** The category being edited; null for a new one. */
  readonly category: DocumentCategoryDTO | null;
  /** Where a new category stands: after the last one. */
  readonly nextOrder: number;
  readonly isPending: boolean;
  readonly onClose: () => void;
  readonly onSubmit: (values: DocumentCategoryCreateDTO, editId?: string) => void;
  readonly onDelete: (category: DocumentCategoryDTO) => void;
}

export const CategoryDialog = ({
  isOpen,
  category,
  nextOrder,
  isPending,
  onClose,
  onSubmit,
  onDelete,
}: CategoryDialogProps): React.JSX.Element => {
  const { t } = useTranslation();
  const formId = useId();
  const [name, setName] = useState(category?.name ?? "");
  const [description, setDescription] = useState(category?.description ?? "");
  const [iconKey, setIconKey] = useState<DocumentIconKey>(category?.icon_key ?? "BookOpen");
  const [audience, setAudience] = useState<Audience>(category ? categoryAudience(category) : "everyone");

  const audiences: readonly SegmentedTabItem<Audience>[] = [
    { id: "everyone", label: t("knowledge_base.audience.everyone_choice", "Wszyscy") },
    { id: "management", label: t("knowledge_base.audience.management_choice", "Tylko kierownictwo") },
  ];

  const isDirty =
    name.trim() !== (category?.name ?? "") || description.trim() !== (category?.description ?? "");

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || isPending) return;
    onSubmit(
      {
        name: trimmed,
        description: description.trim(),
        icon_key: iconKey,
        allowed_roles: categoryRoles(audience),
        order: category?.order ?? nextOrder,
      },
      category?.id,
    );
  };

  return (
    <SheetDialog
      isOpen={isOpen}
      onClose={onClose}
      isDirty={isDirty}
      isBusy={isPending}
      title={
        category
          ? t("knowledge_base.category_dialog.title_edit", "Edytuj kategorię")
          : t("knowledge_base.category_dialog.title_new", "Nowa kategoria")
      }
      footer={
        <>
          {category && (
            <Button
              type="button"
              variant="ghost"
              casing="sentence"
              disabled={isPending}
              onClick={() => onDelete(category)}
              className="mr-auto text-ethereal-crimson hover:text-ethereal-crimson"
            >
              {t("knowledge_base.category_dialog.delete", "Usuń kategorię")}
            </Button>
          )}
          <Button type="button" variant="ghost" casing="sentence" disabled={isPending} onClick={onClose}>
            {t("common.actions.cancel", "Anuluj")}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            casing="sentence"
            isLoading={isPending}
            disabled={!name.trim()}
          >
            {category
              ? t("knowledge_base.category_dialog.save", "Zapisz")
              : t("knowledge_base.category_dialog.create", "Dodaj kategorię")}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-6">
        <Input
          name="name"
          label={t("knowledge_base.category_dialog.name", "Nazwa")}
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={NAME_MAX_LENGTH}
          autoComplete="off"
          required
          disabled={isPending}
        />
        <Textarea
          name="description"
          label={t("knowledge_base.category_dialog.description", "Co w niej jest")}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          maxLength={DESCRIPTION_MAX_LENGTH}
          rows={2}
          disabled={isPending}
        />

        <FormSection heading={t("knowledge_base.category_dialog.audience", "Kto ją widzi")}>
          <SegmentedTabs
            items={audiences}
            value={audience}
            onChange={setAudience}
            ariaLabel={t("knowledge_base.category_dialog.audience", "Kto ją widzi")}
          />
        </FormSection>

        <FormSection heading={t("knowledge_base.category_dialog.icon", "Znak na karcie śpiewaka")}>
          <div
            role="radiogroup"
            aria-label={t("knowledge_base.category_dialog.icon", "Znak na karcie śpiewaka")}
            className="flex flex-wrap gap-1.5"
          >
            {CATEGORY_ICON_KEYS.map((key) => {
              const Icon = CATEGORY_ICONS[key];
              const isChosen = key === iconKey;
              const word = t(`knowledge_base.icons.${key}`, CATEGORY_ICON_WORDS[key]);
              return (
                <Tooltip key={key} content={word}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={isChosen}
                    aria-label={word}
                    onClick={() => setIconKey(key)}
                    disabled={isPending}
                    className={cn(
                      "grid size-11 place-items-center rounded-control border text-ethereal-graphite outline-none transition-colors focus-ring fine-pointer:size-9",
                      isChosen
                        ? "border-ethereal-ink/35 bg-ethereal-ink/8 text-ethereal-ink"
                        : "border-hairline-strong hover:text-ethereal-ink",
                    )}
                  >
                    <Icon size={17} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </Tooltip>
              );
            })}
          </div>
        </FormSection>
      </form>
    </SheetDialog>
  );
};
