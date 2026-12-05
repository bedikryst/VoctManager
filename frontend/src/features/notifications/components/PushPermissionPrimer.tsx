/**
 * @file PushPermissionPrimer.tsx
 * @description Said before the browser's own permission prompt, whose "Block"
 * cannot be asked again: what will arrive and how to turn it off, then the
 * gold act that raises the prompt. A `SheetDialog` over the settings it was
 * opened from; it stays while the subscription is in flight.
 * @module features/notifications/components/PushPermissionPrimer
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { FactList, type Fact } from "@/shared/ui/composites/FactList";
import { SheetDialog } from "@/shared/ui/composites/SheetDialog";
import { Button } from "@/shared/ui/primitives/Button";

export interface PushPermissionPrimerProps {
  readonly isOpen: boolean;
  readonly isLoading: boolean;
  readonly onAccept: () => void;
  readonly onDismiss: () => void;
}

export const PushPermissionPrimer = ({
  isOpen,
  isLoading,
  onAccept,
  onDismiss,
}: PushPermissionPrimerProps): React.JSX.Element => {
  const { t } = useTranslation();

  const facts: Fact[] = [
    {
      id: "what",
      label: t("notifications.primer.fact_what", "Co przychodzi"),
      value: t(
        "notifications.primer.what",
        "Zmiany prób, zaproszenia do projektów i pilne wiadomości od menedżerów.",
      ),
    },
    {
      id: "control",
      label: t("notifications.primer.fact_control", "Wyłączanie"),
      value: t(
        "notifications.primer.control",
        "Każdy rodzaj osobno, tutaj w ustawieniach.",
      ),
    },
  ];

  return (
    <SheetDialog
      isOpen={isOpen}
      onClose={onDismiss}
      isBusy={isLoading}
      title={t("notifications.primer.title", "Powiadomienia na tym urządzeniu")}
      description={t(
        "notifications.primer.description",
        "Za chwilę przeglądarka zapyta o zgodę. Potem powiadomienia przychodzą na to urządzenie, także gdy aplikacja jest zamknięta.",
      )}
      footer={
        <>
          <Button variant="ghost" onClick={onDismiss} disabled={isLoading}>
            {t("notifications.primer.not_now", "Nie teraz")}
          </Button>
          <Button variant="primary" onClick={onAccept} isLoading={isLoading}>
            {t("notifications.primer.enable", "Włącz powiadomienia")}
          </Button>
        </>
      }
    >
      <FactList facts={facts} gutter="dialog" className="pb-3" />
    </SheetDialog>
  );
};
