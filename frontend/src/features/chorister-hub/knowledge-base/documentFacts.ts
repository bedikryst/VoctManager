/**
 * @file documentFacts.ts
 * @description A Niezbędnik document's facts as a row and the PDF viewer read
 * them: its kind ("PDF", "DOCX") and its size in the reader's language.
 * @module features/chorister-hub/knowledge-base/documentFacts
 */

import i18n from "@/shared/config/i18n";

import type { DocumentFileDTO } from "../types/chorister-hub.dto";

const KIND_BY_MIME: Readonly<Record<string, string>> = {
  "application/pdf": "PDF",
  "application/msword": "DOC",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
  "application/vnd.ms-excel": "XLS",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "XLSX",
  "application/vnd.ms-powerpoint": "PPT",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PPTX",
  "text/plain": "TXT",
  "image/png": "PNG",
  "image/jpeg": "JPG",
};

export const isPdfDocument = (document: Pick<DocumentFileDTO, "mime_type">): boolean =>
  document.mime_type === "application/pdf";

/** "PDF", "DOCX"; an unknown type by its subtype, never the raw MIME string. */
export const documentKind = (document: Pick<DocumentFileDTO, "mime_type">): string =>
  KIND_BY_MIME[document.mime_type] ?? (document.mime_type.split("/")[1] ?? "").toUpperCase();

/** "820 KB", "1,2 MB"; nothing for an empty or unknown size. */
export const formatFileSize = (bytes: number): string => {
  if (bytes <= 0) return "";
  const number = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 });
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${Math.round(bytes / 1024)} KB`;
  return `${number.format(bytes / 1_048_576)} MB`;
};

/** The row's byline, joined by commas in the caller: kind, then size. */
export const documentFacts = (document: Pick<DocumentFileDTO, "mime_type" | "file_size_bytes">): string[] =>
  [documentKind(document), formatFileSize(document.file_size_bytes)].filter((fact) => fact !== "");
