/**
 * @file ReadinessControl.tsx
 * @description The singer's three-state practice readiness self-report, as
 * the panel's one value control (`SegmentedTabs`, equal keys across the
 * page's column), and the state as a word for the songbook's rows.
 */
import React from "react";
import { useTranslation } from "react-i18next";

import { SegmentedTabs } from "@/shared/ui/composites/SegmentedTabs";
import { Text } from "@/shared/ui/primitives/typography";
import type { MaterialsReadinessStatus } from "../types/materials.dto";

const STATES: readonly {
  id: MaterialsReadinessStatus;
  labelKey: string;
  fallback: string;
}[] = [
  { id: "NOT_STARTED", labelKey: "materials.readiness.not_started", fallback: "Nie zaczęte" },
  { id: "IN_PROGRESS", labelKey: "materials.readiness.in_progress", fallback: "Ćwiczę" },
  { id: "READY", labelKey: "materials.readiness.ready", fallback: "Znam partię" },
];

interface ReadinessControlProps {
  value: MaterialsReadinessStatus;
  onChange: (next: MaterialsReadinessStatus) => void;
  disabled?: boolean;
  className?: string;
}

export const ReadinessControl = ({
  value,
  onChange,
  disabled = false,
  className,
}: ReadinessControlProps): React.JSX.Element => {
  const { t } = useTranslation();

  return (
    <SegmentedTabs
      fill
      items={STATES.map(({ id, labelKey, fallback }) => ({ id, label: t(labelKey, fallback) }))}
      value={value}
      onChange={(next) => {
        if (!disabled) onChange(next);
      }}
      ariaLabel={t("materials.readiness.group_label", "Twoja gotowość")}
      className={className}
    />
  );
};

/**
 * The state as a word in a songbook row: `Znam partię` in ink, `Ćwiczę` in the
 * row's graphite, and nothing for a part not started, which is where every
 * part begins and so says nothing.
 */
export const ReadinessWord = ({
  value,
}: {
  value: MaterialsReadinessStatus;
}): React.JSX.Element | null => {
  const { t } = useTranslation();
  if (value === "NOT_STARTED") return null;
  const state = STATES.find((entry) => entry.id === value) ?? STATES[0];
  return (
    <Text as="span" size={null} color={value === "READY" ? "default" : "inherit"} weight={value === "READY" ? "medium" : undefined}>
      {t(state.labelKey, state.fallback)}
    </Text>
  );
};
