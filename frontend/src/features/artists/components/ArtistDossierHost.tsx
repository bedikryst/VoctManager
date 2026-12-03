/**
 * @file ArtistDossierHost.tsx
 * @description A member's record wherever a list of members opens one: the
 * roster and a project's Obsada. The host is three overlays and their state:
 * the dossier (`ArtistDossier`, a side panel), the editor its "Edytuj" opens
 * (`ArtistEditorPanel`) and the composer its "Napisz wiadomość" opens
 * (`NewThreadModal`). The dossier leaves before either opens over it, since a
 * page-level overlay never stands over a side panel. A resent invitation is
 * tracked per member, so a second member's resend runs while the first is in
 * flight.
 *
 * `useArtistOverlays` holds the state and the acts a page's rows call;
 * `ArtistDossierHost` draws the overlays from it.
 * @module features/artists/components/ArtistDossierHost
 */

import React, { useCallback, useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";

import { toastApiError } from "@/shared/api/errors";
import { useVoiceTypes } from "@/shared/api/options.queries";
import type { Artist } from "@/shared/types";
import { NewThreadModal } from "@/features/messages/components/NewThreadModal";

import { useResendActivation } from "../api/artist.queries";
import ArtistEditorPanel from "./ArtistEditorPanel";
import { ArtistDossier } from "./ArtistDossier";

/** The time an overlay takes to leave before its subject is cleared. */
const LEAVE_MS = 300;

export interface ArtistOverlays {
  readonly dossierTarget: Artist | null;
  readonly isDossierOpen: boolean;
  readonly openDossier: (artist: Artist) => void;
  readonly closeDossier: () => void;
  readonly editingArtist: Artist | null;
  readonly isPanelOpen: boolean;
  /** The editor: a member's, or a new one's, its name prefilled from a search. */
  readonly openPanel: (artist?: Artist | null, initialNameContext?: string) => void;
  readonly closePanel: () => void;
  readonly initialSearchContext: string;
  readonly messageTarget: Artist | null;
  readonly isMessageOpen: boolean;
  readonly openMessage: (artist: Artist) => void;
  readonly closeMessage: () => void;
  readonly resendActivation: (artist: Artist) => Promise<void>;
  readonly resendingIds: ReadonlySet<string>;
}

export const useArtistOverlays = (): ArtistOverlays => {
  const { t } = useTranslation();
  const resendActivationMutation = useResendActivation();

  const [dossierTarget, setDossierTarget] = useState<Artist | null>(null);
  const [isDossierOpen, setIsDossierOpen] = useState(false);
  const [editingArtist, setEditingArtist] = useState<Artist | null>(null);
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [initialSearchContext, setInitialSearchContext] = useState("");
  const [messageTarget, setMessageTarget] = useState<Artist | null>(null);
  const [isMessageOpen, setIsMessageOpen] = useState(false);
  const [resendingIds, setResendingIds] = useState<ReadonlySet<string>>(() => new Set());

  const openDossier = useCallback((artist: Artist) => {
    setDossierTarget(artist);
    setIsDossierOpen(true);
  }, []);

  const closeDossier = useCallback(() => {
    setIsDossierOpen(false);
    setTimeout(() => setDossierTarget(null), LEAVE_MS);
  }, []);

  const openPanel = useCallback((artist: Artist | null = null, initialNameContext = "") => {
    setEditingArtist(artist);
    setInitialSearchContext(initialNameContext);
    setIsPanelOpen(true);
  }, []);

  const closePanel = useCallback(() => {
    setIsPanelOpen(false);
    setTimeout(() => {
      setEditingArtist(null);
      setInitialSearchContext("");
    }, LEAVE_MS);
  }, []);

  const openMessage = useCallback((artist: Artist) => {
    setMessageTarget(artist);
    setIsMessageOpen(true);
  }, []);

  const closeMessage = useCallback(() => {
    setIsMessageOpen(false);
    setTimeout(() => setMessageTarget(null), LEAVE_MS);
  }, []);

  const resendActivation = useCallback(
    async (artist: Artist) => {
      // A double tap on one member is dropped; another member's resend runs.
      if (resendingIds.has(artist.id)) return;
      setResendingIds((previous) => new Set(previous).add(artist.id));
      const toastId = toast.loading(t("artists.toast.resending_activation", "Wysyłanie zaproszenia..."));
      try {
        await resendActivationMutation.mutateAsync(artist.id);
        toast.success(
          t("artists.toast.resent_activation_success", {
            defaultValue: "Ponownie wysłano zaproszenie na {{email}}.",
            email: artist.email ?? "",
          }),
          { id: toastId },
        );
      } catch (error) {
        toastApiError(error, t, {
          id: toastId,
          fallbackDescription: t(
            "artists.toast.resend_activation_error_desc",
            "Nie udało się wysłać zaproszenia aktywacyjnego.",
          ),
        });
      } finally {
        setResendingIds((previous) => {
          const next = new Set(previous);
          next.delete(artist.id);
          return next;
        });
      }
    },
    [resendActivationMutation, resendingIds, t],
  );

  return {
    dossierTarget,
    isDossierOpen,
    openDossier,
    closeDossier,
    editingArtist,
    isPanelOpen,
    openPanel,
    closePanel,
    initialSearchContext,
    messageTarget,
    isMessageOpen,
    openMessage,
    closeMessage,
    resendActivation,
    resendingIds,
  };
};

export const ArtistDossierHost = ({ overlays }: { readonly overlays: ArtistOverlays }): React.JSX.Element => {
  const { data: voiceTypes = [] } = useVoiceTypes();
  const {
    dossierTarget,
    isDossierOpen,
    closeDossier,
    editingArtist,
    isPanelOpen,
    openPanel,
    closePanel,
    initialSearchContext,
    messageTarget,
    isMessageOpen,
    openMessage,
    closeMessage,
    resendActivation,
    resendingIds,
  } = overlays;

  return (
    <>
      <ArtistEditorPanel
        isOpen={isPanelOpen}
        onClose={closePanel}
        artist={editingArtist}
        voiceTypes={voiceTypes}
        initialSearchContext={initialSearchContext}
      />

      {messageTarget && (
        <NewThreadModal
          isOpen={isMessageOpen}
          onClose={closeMessage}
          isManager
          presetArtistId={messageTarget.id}
          presetArtistName={`${messageTarget.first_name} ${messageTarget.last_name}`}
        />
      )}

      <ArtistDossier
        isOpen={isDossierOpen}
        onClose={closeDossier}
        artist={dossierTarget}
        onEdit={(artist) => {
          closeDossier();
          openPanel(artist);
        }}
        onMessage={(artist) => {
          closeDossier();
          openMessage(artist);
        }}
        onResendActivation={(artist) => void resendActivation(artist)}
        isResending={dossierTarget !== null && resendingIds.has(dossierTarget.id)}
      />
    </>
  );
};
