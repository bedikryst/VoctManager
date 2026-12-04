/**
 * @file ReadinessControl.tsx
 * @description The singer's three-state practice readiness self-report, as
 * the panel's one value control (`SegmentedTabs`, equal keys across the
 * page's column), plus a compact dot for the songbook's rows in their status
 * hues (sage ready, gold in progress, neutral untouched).
 */
import React from "react";
import { useTranslation } from "react-i18next";
import { CircleCheck, CircleDashed, CircleDotDashed } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { SegmentedTabs } from "@/shared/ui/composites/SegmentedTabs";
import type { MaterialsReadinessStatus } from "../types/materials.dto";

const STATES: readonly {
  id: MaterialsReadinessStatus;
  labelKey: string;
  fallback: string;
  Icon: typeof CircleDashed;
}[] = [
  { id: "NOT_STARTED", labelKey: "materials.readiness.not_started", fallback: "Nie zaczęte", Icon: CircleDashed },
  { id: "IN_PROGRESS", labelKey: "materials.readiness.in_progress", fallback: "Ćwiczę", Icon: CircleDotDashed },
  { id: "READY", labelKey: "materials.readiness.ready", fallback: "Znam partię", Icon: CircleCheck },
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

/** Compact status dot for list rows — readable at a glance, no interaction. */
export const ReadinessDot = ({
  value,
  className,
}: {
  value: MaterialsReadinessStatus;
  className?: string;
}): React.JSX.Element => {
  const { t } = useTranslation();
  const state = STATES.find((entry) => entry.id === value) ?? STATES[0];
  const Icon = state.Icon;

  return (
    <span
      title={t(state.labelKey, state.fallback)}
      className={cn(
        "inline-flex shrink-0 items-center justify-center",
        value === "READY"
          ? "text-ethereal-sage"
          : value === "IN_PROGRESS"
            ? "text-ethereal-gold"
            : "text-ethereal-graphite/35",
        className,
      )}
    >
      <Icon size={15} aria-hidden="true" />
    </span>
  );
};
