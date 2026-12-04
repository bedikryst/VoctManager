/**
 * @file archive.dto.ts
 * @description Data Transfer Objects for the Archive domain.
 * Mirrors backend [archive.dtos.PieceWriteDTO] for the manager-edit form.
 * Sub-entities (editions, recordings, translations, movements, program_notes)
 * have their own dedicated endpoints and are NOT written via this DTO.
 */

import type {
  Epoch,
  LatinPronunciationCode,
  Piece,
  PrintTextChoice,
  ScoreLicenseType,
  StartingPitch,
  TrackKind,
  VoiceLine,
} from "@/shared/types";

export interface VoiceRequirementDTO {
  voice_line: VoiceLine;
  quantity: number;
  /**
   * Arrangement this line belongs to. `null` = the whole piece — the resting
   * state, and what every requirement written before editions could carry a
   * divisi of their own means. An edition that declares its own lines
   * OVERRIDES the piece-wide layer for that edition; the two never merge.
   */
  edition?: string | null;
}

/**
 * One piece-wide divisi for many pieces at once — mirrors backend
 * [archive.dtos.PieceVoiceLayoutBulkDTO]. The server refuses an `edition` on
 * any entry, so the entries here carry none.
 */
export interface VoiceLayoutBulkDTO {
  piece_ids: string[];
  voice_requirements: ReadonlyArray<Pick<VoiceRequirementDTO, "voice_line" | "quantity">>;
}

export interface VoiceLayoutBulkResult {
  updated: number;
  piece_ids: string[];
}

export interface TrackUploadDTO {
  pieceId: string | number;
  voiceLine: string;
  /** Practice take (mixer) or the tempo giusto take — see [trackSlots]. */
  kind: TrackKind;
  file: File;
  /** Practice note shown with the track. */
  description?: string;
  /**
   * Arrangement this take belongs to. Omit / `null` for a track that applies to
   * the whole piece — the resting state for a work with a single edition.
   */
  editionId?: string | null;
}

/**
 * What a manager can correct without re-uploading the audio. A take moved to
 * tempo giusto lands on Tutti server-side; one moved back keeps Tutti.
 */
export interface TrackPatchDTO {
  description?: string;
  voice_part?: VoiceLine;
  kind?: TrackKind;
}

export interface ComposerWriteDTO {
  first_name?: string;
  last_name: string;
  birth_year?: string;
  death_year?: string;
}

export interface PieceWriteDTO {
  title: string;
  /** UUID of the composer FK. `null` clears it (e.g. traditional/anonymous works). */
  composer_id?: string | null;
  arranger?: string;
  language?: string;
  estimated_duration?: number | null;
  voicing?: string;
  description?: string;
  lyrics_original?: string;
  lyrics_ipa?: string;
  composition_year?: number | null;
  epoch?: Epoch | "";
  opus_catalog?: string;
  musical_key?: string;
  /** Ordered rehearsal pitches, top voice first — see shared/types StartingPitch. */
  starting_pitches?: StartingPitch[];
  text_source?: string;
  /** JSON list of `{voice_line, quantity}` — replaces full divisi atomically. */
  voice_requirements?: VoiceRequirementDTO[];
}

/**
 * Subset of `PieceWriteDTO` the Piece Card uses for dirty-field patches. Title
 * is required in the write DTO but optional here so individual fields can patch
 * without re-sending it. Since the Piece Card unified the edit + verify surfaces,
 * it covers the full editable set — composer FK, notes and divisi included.
 */
export interface PiecePatchDTO {
  title?: string;
  /** UUID of the composer FK. `null` clears it (traditional/anonymous works). */
  composer_id?: string | null;
  arranger?: string;
  opus_catalog?: string;
  musical_key?: string;
  /** Ordered rehearsal pitches, top voice first — see shared/types StartingPitch. */
  starting_pitches?: StartingPitch[];
  language?: string;
  voicing?: string;
  text_source?: string;
  composition_year?: number | null;
  epoch?: Epoch | "";
  estimated_duration?: number | null;
  lyrics_original?: string;
  lyrics_ipa?: string;
  /** Conductor's internal notes. */
  description?: string;
  voice_requirements?: VoiceRequirementDTO[];
  /** The book card's sung text; a PATCH carrying only this leaves the record's metadata alone. */
  print_text_choice?: PrintTextChoice;
}

/**
 * Historical alias kept for call-site stability. Read responses are
 * `shared/types/Piece` — no extra client-side enrichment needed.
 */
export type EnrichedPiece = Piece;

// ===========================================================================
// ScoreEdition — DTOs for upload + workflow control
// ===========================================================================

export interface ScoreEditionUploadDTO {
  pdf_file: File;
  original_filename?: string;
  publisher?: string;
  edition_year?: number | null;
  editor_name?: string;
  is_default?: boolean;
  /** If set, the resolver step is skipped — the upload attaches as another
   *  edition of this existing piece. */
  piece_id?: string;
  /** Latin pronunciation for a guide this upload writes. Omit for German, the
   *  one the analysis writes; another system costs one extra recompute. */
  latin_system?: LatinPronunciationCode;
}

export interface ScoreEditionPatchDTO {
  publisher?: string;
  edition_year?: number | null;
  editor_name?: string;
  is_default?: boolean;
  /** Copyright status — drives export gating, watermarking and access logging. */
  license_type?: ScoreLicenseType;
  /** Physical copies owned (LICENSED_COPIES only); null clears it. */
  copies_owned?: number | null;
  /** One system per page — the stand opens this edition's pages whole. */
  stand_whole_page?: boolean;
}
