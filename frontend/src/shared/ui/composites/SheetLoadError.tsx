/**
 * @file SheetLoadError.tsx
 * @description What a sheet shows when the data it opens on did not arrive:
 * the failure in one sentence, in the sheet's voice (Cormorant, as the empty
 * shelf speaks), and the one thing to do about it. It stands where the loader
 * stood, centred in the sheet, so a failed request never leaves the loader
 * turning with nothing to wait for.
 * @module shared/ui/composites/SheetLoadError
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/shared/ui/primitives/Button";
import { Heading, Text } from "@/shared/ui/primitives/typography";

interface SheetLoadErrorProps {
  readonly onRetry: () => void;
}

export const SheetLoadError = ({ onRetry }: SheetLoadErrorProps): React.JSX.Element => {
  const { t } = useTranslation();
  return (
    <div role="alert" className="flex min-h-(--sheet-h) flex-col items-center justify-center gap-5 px-6 text-center">
      <Heading as="p" size="4xl" weight="medium" className="max-w-[16em] text-balance">
        {t("common.load_error.title", "Nie udało się wczytać tej strony.")}
      </Heading>
      <Text as="p" size="md" color="graphite" className="max-w-[32em] text-balance">
        {t("common.load_error.description", "Serwer nie odpowiedział. Sprawdź połączenie i spróbuj ponownie.")}
      </Text>
      <Button variant="outline" casing="sentence" onClick={onRetry}>
        {t("common.actions.retry", "Spróbuj ponownie")}
      </Button>
    </div>
  );
};
