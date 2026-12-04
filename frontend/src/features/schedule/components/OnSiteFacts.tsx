/**
 * @file OnSiteFacts.tsx
 * @description What a singer would otherwise have to ask a stranger for at the
 * door: the entrance, the parking, the dressing room and the one number to
 * call, as the concert day's page reads them under `Na miejscu` (the caller
 * holds that heading). Only what the producer entered stands; the number is a
 * `tel:` link, so a tap at the door calls it.
 *
 * They live in the app as well as on the printed day card because that card is
 * a blob fetched on demand and excluded from the query persister: outside a
 * church with no signal it is the one document that cannot open, while this
 * paints from the persisted cache.
 * @module features/schedule/components/OnSiteFacts
 */

import React from "react";
import { useTranslation } from "react-i18next";

import type { Project } from "@/shared/types";
import { cn } from "@/shared/lib/utils";
import { Text } from "@/shared/ui/primitives/typography";

/** Only the day-of columns; the block never reads anything else off a project. */
export type OnSiteProject = Pick<
  Project,
  | "entrance_note"
  | "parking_note"
  | "dressing_room_note"
  | "onsite_contact_name"
  | "onsite_contact_phone"
>;

const read = (value?: string | null): string => value?.trim() || "";

/**
 * Whether there is anything to state at all. The caller owns the heading and
 * leaves the section out without a fact, so it has to be able to ask first.
 */
export const hasOnSiteFacts = (project: OnSiteProject): boolean =>
  Boolean(
    read(project.entrance_note) ||
      read(project.parking_note) ||
      read(project.dressing_room_note) ||
      read(project.onsite_contact_name) ||
      read(project.onsite_contact_phone),
  );

interface OnSiteFactsProps {
  readonly project: OnSiteProject;
  readonly className?: string;
}

export const OnSiteFacts = ({ project, className }: OnSiteFactsProps): React.JSX.Element => {
  const { t } = useTranslation();

  const contactName = read(project.onsite_contact_name);
  const contactPhone = read(project.onsite_contact_phone);
  // Unnamed, the role is the name: "Kontakt na miejscu" alone over the number.
  const facts = [
    { id: "entrance", label: t("schedule.card.onsite.entrance", "Wejście"), value: read(project.entrance_note) },
    { id: "parking", label: t("schedule.card.onsite.parking", "Parking"), value: read(project.parking_note) },
    {
      id: "dressing_room",
      label: t("schedule.card.onsite.dressing_room", "Garderoba"),
      value: read(project.dressing_room_note),
    },
    { id: "contact", label: t("schedule.card.onsite.contact", "Kontakt na miejscu"), value: contactName },
  ].filter((fact) => fact.value || (fact.id === "contact" && contactPhone));

  return (
    <dl className={cn("flex flex-col gap-2.5", className)}>
      {facts.map((fact) => (
        <div key={fact.id} className="flex flex-col gap-0.5 sm:flex-row sm:gap-4">
          <Text as="dt" size="sm" color="graphite" className="shrink-0 sm:w-36">
            {fact.label}
          </Text>
          <Text as="dd" size="base" className="min-w-0 whitespace-pre-line">
            {fact.value}
            {fact.id === "contact" && contactPhone && (
              <>
                {fact.value && ", "}
                <a
                  href={`tel:${contactPhone.replace(/\s+/g, "")}`}
                  className="rounded-chip whitespace-nowrap underline decoration-ethereal-graphite/40 underline-offset-4 hover:text-ethereal-ink focus-ring"
                >
                  {contactPhone}
                </a>
              </>
            )}
          </Text>
        </div>
      ))}
    </dl>
  );
};
