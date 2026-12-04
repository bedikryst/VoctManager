/**
 * @file DayPlanForm.tsx
 * @description The day's half of a project's details, Szczegóły → Plan dnia:
 * the plan itself (`DayPlanEditor`: the call, the points and the anchors on one
 * axis) and `Na miejscu`, what the singers need once they have found the
 * address (door, parking, dressing room, the number to call; every field is
 * published to them). From `@5xl` the two stand side by side. It edits the
 * hub's shared form, so its changes and Wydarzenie's leave in one save.
 * @module features/projects/editors/tabs/DayPlanForm
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Input } from "@/shared/ui/primitives/Input";

import { DayPlanEditor } from "../../components/dayplan/DayPlanEditor";
import { DETAILS_FORM_ID, type UseDetailsFormResult } from "../hooks/useDetailsForm";

interface DayPlanFormProps {
  readonly form: UseDetailsFormResult;
}

export const DayPlanForm = ({ form }: DayPlanFormProps): React.JSX.Element => {
  const { t } = useTranslation();
  const { formData, setFormData, handleSubmit } = form;

  return (
    <div className="@container">
      <form
        id={DETAILS_FORM_ID}
        onSubmit={handleSubmit}
        className="grid grid-cols-1 gap-x-12 gap-y-10 @5xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] @5xl:items-start"
      >
        <DayPlanEditor form={form} />

        <section className="flex flex-col">
          <SectionLabel>{t("projects.details_tab.sections.onsite", "Na miejscu")}</SectionLabel>
          <div className="flex flex-col gap-5">
            <Input
              label={t("projects.details_tab.fields.entrance", "Wejście / brama")}
              type="text"
              value={formData.entrance_note}
              onChange={(event) => setFormData({ ...formData, entrance_note: event.target.value })}
              placeholder={t("projects.details_tab.placeholders.entrance", "np. wejście boczne od Rakowieckiej, brama nr 2")}
            />
            <Input
              label={t("projects.details_tab.fields.parking", "Parking")}
              type="text"
              value={formData.parking_note}
              onChange={(event) => setFormData({ ...formData, parking_note: event.target.value })}
              placeholder={t("projects.details_tab.placeholders.parking", "np. dziedziniec, wjazd do 18:00")}
            />
            <Input
              label={t("projects.details_tab.fields.dressing_room", "Garderoba")}
              type="text"
              value={formData.dressing_room_note}
              onChange={(event) => setFormData({ ...formData, dressing_room_note: event.target.value })}
              placeholder={t("projects.details_tab.placeholders.dressing_room", "np. sala pod wieżą, klucz u zakrystiana")}
            />
            {/* The one number that prints on every sheet. It is typed for this
                concert, not read off anybody's profile, which is what makes
                publishing it to the whole choir the producer's decision rather
                than a leak. */}
            <Input
              label={t("projects.details_tab.fields.onsite_contact_name", "Kontakt na miejscu")}
              type="text"
              value={formData.onsite_contact_name}
              onChange={(event) => setFormData({ ...formData, onsite_contact_name: event.target.value })}
              placeholder={t("projects.details_tab.placeholders.onsite_contact_name", "np. Anna Nowak (produkcja)")}
            />
            <Input
              label={t("projects.details_tab.fields.onsite_contact_phone", "Telefon na miejscu")}
              type="tel"
              value={formData.onsite_contact_phone}
              onChange={(event) => setFormData({ ...formData, onsite_contact_phone: event.target.value })}
              placeholder={t("projects.details_tab.placeholders.onsite_contact_phone", "+48 600 000 000")}
            />
          </div>
        </section>
      </form>
    </div>
  );
};
