/**
 * @file EventDetailsForm.tsx
 * @description The event's half of a project's details, as sections on the
 * sheet: what the event IS (its venue, time, conductor, zone and kind) and
 * what the ENSEMBLE is told (attire, a reference playlist, notes; every field
 * of it is published to the singers). Szczegóły → Wydarzenie renders it on the
 * hub's shared form, and `/panel/projects/new` creates a project from it
 * alone, which is where the title is typed; once the project exists its title
 * is edited at the head of the hub.
 * @module features/projects/editors/tabs/EventDetailsForm
 */

import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { LocationPicker } from "@/features/logistics/components/LocationPicker";
import { DateTimeField } from "@/shared/ui/composites/DateTimeField";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Input } from "@/shared/ui/primitives/Input";
import { Select, type SelectOption } from "@/shared/ui/primitives/Select";
import { Textarea } from "@/shared/ui/primitives/Textarea";
import { Caption } from "@/shared/ui/primitives/typography";

import { useProjectArtistsDictionary } from "../../api/project.queries";
import { TimezoneField } from "../../components/TimezoneField";
import { PROJECT_EVENT_KIND, type ProjectEventKind } from "../../constants/projectDomain";
import { DETAILS_FORM_ID, type UseDetailsFormResult } from "../hooks/useDetailsForm";

/** An evening concert is the norm here; the picker only proposes it. */
const CONCERT_DEFAULT_TIME = "19:00";

interface EventDetailsFormProps {
  readonly form: UseDetailsFormResult;
  /** A project being created, whose title is typed here. */
  readonly isNew: boolean;
}

export const EventDetailsForm = ({ form, isNew }: EventDetailsFormProps): React.JSX.Element => {
  const { t } = useTranslation();
  const { formData, setFormData, handleSubmit } = form;
  const { data: artists } = useProjectArtistsDictionary();

  // The four kinds are a closed set the API validates, so they are named here
  // rather than fetched; the liturgical *vocabulary* is the opposite case and
  // stays server-side, where one table names every moment for every reader.
  const eventKindOptions = useMemo<SelectOption[]>(
    () => [
      { value: PROJECT_EVENT_KIND.CONCERT, label: t("projects.details_tab.event_kind.concert", "Koncert") },
      { value: PROJECT_EVENT_KIND.MASS, label: t("projects.details_tab.event_kind.mass", "Msza") },
      { value: PROJECT_EVENT_KIND.WEDDING, label: t("projects.details_tab.event_kind.wedding", "Msza ślubna") },
      { value: PROJECT_EVENT_KIND.OTHER, label: t("projects.details_tab.event_kind.other", "Inne wydarzenie") },
    ],
    [t],
  );

  const conductorOptions = useMemo<SelectOption[]>(
    () =>
      artists
        .filter((artist) => artist.voice_type === "DIR")
        .map((artist) => ({
          value: String(artist.id),
          label: `${artist.first_name} ${artist.last_name}`.trim(),
        })),
    [artists],
  );

  // The two sections stand side by side only where each keeps room for its own
  // two columns of fields: measured on the form's box, since the hub's sheet
  // and the new project's page give it different widths.
  return (
    <div className="@container">
      <form
        id={DETAILS_FORM_ID}
        onSubmit={handleSubmit}
        className="grid grid-cols-1 gap-x-12 gap-y-10 @5xl:grid-cols-2 @5xl:items-start"
      >
        {/* Labelled as its neighbour is, so the two columns read as two
            sections. In the hub the view's tab already says `Wydarzenie`,
            right above, so the label names what the column holds. */}
        <section className="flex flex-col">
          <SectionLabel>
            {isNew
              ? t("projects.details_tab.sections.event", "Wydarzenie")
              : t("projects.details_tab.sections.when_where", "Termin i miejsce")}
          </SectionLabel>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {isNew && (
              <div className="md:col-span-2">
                <Input
                  label={t("projects.details_tab.fields.title", "Tytuł projektu *")}
                  type="text"
                  required
                  value={formData.title}
                  onChange={(event) => setFormData({ ...formData, title: event.target.value })}
                />
              </div>
            )}

            {/* The whole width: a venue's name is the longest value in the
              section, and the one a half column clipped mid-word. */}
            <div className="md:col-span-2">
              <LocationPicker
                label={t("projects.details_tab.fields.location", "Miejsce wydarzenia")}
                value={formData.location_id || ""}
                onChange={(locationId, location) =>
                  setFormData({
                    ...formData,
                    location_id: locationId || null,
                    // The venue owns the timezone: every field of the details is
                    // wall-clock in it, so adopting it here is what keeps the
                    // stated hour and the stored instant the same event.
                    timezone: location?.timezone || formData.timezone,
                  })
                }
                placeholder={t("projects.details_tab.placeholders.location", "Wybierz miejsce")}
                clearLabel={t("projects.details_tab.placeholders.location_clear", "Bez lokalizacji")}
              />
            </div>

            <DateTimeField
              label={t("projects.details_tab.fields.date_time", "Data i godzina *")}
              required
              value={formData.date_time}
              onChange={(date_time) => setFormData({ ...formData, date_time })}
              defaultTime={CONCERT_DEFAULT_TIME}
            />

            <Select
              label={t("projects.details_tab.fields.conductor", "Dyrygent")}
              value={formData.conductor || ""}
              onValueChange={(conductor) => setFormData({ ...formData, conductor: conductor || null })}
              placeholder={t("projects.details_tab.placeholders.conductor", "Wybierz dyrygenta")}
              clearLabel={t("projects.details_tab.placeholders.conductor_clear", "Bez dyrygenta")}
              options={conductorOptions}
            />

            <div className="md:col-span-2">
              <TimezoneField
                timezone={formData.timezone}
                onChange={(timezone) => setFormData({ ...formData, timezone })}
              />
            </div>

            {/* Not a label on the poster: this is the answer that decides
              whether the programme is a running order or an order of
              service, and the cast is told when it changes. */}
            <div className="flex flex-col gap-1.5">
              <Select
                label={t("projects.details_tab.fields.event_kind", "Rodzaj wydarzenia")}
                value={formData.event_kind}
                onValueChange={(eventKind) => setFormData({ ...formData, event_kind: eventKind as ProjectEventKind })}
                options={eventKindOptions}
              />
              <Caption color="muted" className="ml-1">
                {t(
                  "projects.details_tab.event_kind.hint",
                  "Msza i ślub pozwalają przypisać utworom miejsce w liturgii.",
                )}
              </Caption>
            </div>
          </div>
        </section>

        <section className="flex flex-col">
          <SectionLabel>{t("projects.details_tab.sections.ensemble_info", "Informacje dla zespołu")}</SectionLabel>
          <div className="flex flex-col gap-5">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Input
                label={t("projects.details_tab.fields.dress_code_female", "Ubiór: panie")}
                type="text"
                value={formData.dress_code_female || ""}
                onChange={(event) => setFormData({ ...formData, dress_code_female: event.target.value })}
                placeholder={t("projects.details_tab.placeholders.dress_code_female", "np. czarna suknia chóralna")}
              />
              <Input
                label={t("projects.details_tab.fields.dress_code_male", "Ubiór: panowie")}
                type="text"
                value={formData.dress_code_male || ""}
                onChange={(event) => setFormData({ ...formData, dress_code_male: event.target.value })}
                placeholder={t("projects.details_tab.placeholders.dress_code_male", "np. frak, biała muszka")}
              />
            </div>

            <Input
              label={t("projects.details_tab.fields.spotify", "Playlista Spotify")}
              type="url"
              value={formData.spotify_playlist_url || ""}
              onChange={(event) => setFormData({ ...formData, spotify_playlist_url: event.target.value })}
              placeholder={t("projects.details_tab.placeholders.spotify", "Wklej link do playlisty z referencjami")}
            />

            <Textarea
              label={t("projects.details_tab.fields.description", "Opis wydarzenia")}
              rows={4}
              value={formData.description || ""}
              onChange={(event) => setFormData({ ...formData, description: event.target.value })}
              placeholder={t("projects.details_tab.placeholders.description", "np. proszę o punktualność")}
            />
          </div>
        </section>
      </form>
    </div>
  );
};
