/**
 * @file SettingsLayout.tsx
 * @description Ustawienia, laid in the sheet as an index beside its page
 * (`ShellSheet`), as Biuro is. The index opens with whose settings these are
 * (`SettingsIdentity`), then lists the sections in three runs parted by rules
 * (`SETTINGS_RUNS`); the open section is the page, under its own title. Nothing
 * on the cover marks this place, so the index's travelling stroke is the
 * screen's gold for the current place. On a phone the index has no column: the
 * identity and the sections as a row of tabs stand over the page.
 *
 * Every section lives at its own address (`/panel/settings/:section`). Only the
 * page fades on a change of section; the index stays. Stroje (the wardrobe
 * sizes) says `do uzupełnienia` beside its name while a size is missing.
 * @module features/settings/components/SettingsLayout
 */

import React from "react";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { Navigate, useParams } from "react-router-dom";

import { NotificationsTab } from "@/features/settings/components/NotificationsTab";
import { RouteTabs, type RouteTabItem } from "@/shared/ui/composites/RouteTabs";
import { ShellIndex, ShellIndexPlace, ShellIndexRule } from "@/shared/ui/composites/ShellIndex";
import { ShellSheet } from "@/shared/ui/composites/ShellSheet";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { DURATION, EASE } from "@/shared/ui/kinematics/motion-presets";

import { useSettingsData } from "../api/settings.queries";
import {
  SETTINGS_RUNS,
  SETTINGS_SECTIONS,
  isSettingsSection,
  settingsPath,
  type SettingsSectionId,
} from "../constants/sections";
import { AppTab } from "./AppTab";
import { GeneralTab } from "./GeneralTab";
import { IntegrationsTab } from "./IntegrationsTab";
import { LogisticsTab } from "./LogisticsTab";
import { PrivacyTab } from "./PrivacyTab";
import { SecurityTab } from "./SecurityTab";
import { SettingsIdentity } from "./SettingsIdentity";

const renderSection = (section: SettingsSectionId): React.ReactNode => {
  switch (section) {
    case "profile":
      return <GeneralTab />;
    case "security":
      return <SecurityTab />;
    case "notifications":
      return <NotificationsTab />;
    case "calendar":
      return <IntegrationsTab />;
    case "logistics":
      return <LogisticsTab />;
    case "app":
      return <AppTab />;
    case "privacy":
      return <PrivacyTab />;
  }
};

export default function SettingsLayout(): React.JSX.Element {
  const { t } = useTranslation();
  const { section } = useParams<{ section?: string }>();
  const { data: user } = useSettingsData();

  if (!isSettingsSection(section)) return <Navigate to={settingsPath("profile")} replace />;

  const profile = user?.profile;
  const logisticsOpen = Boolean(profile) && (!profile?.clothing_size || !profile?.shoe_size || !profile?.height_cm);
  const label = t("settings.nav.aria", "Spis ustawień");

  const index = (
    <>
      <SettingsIdentity user={user} layout="index" />
      <ShellIndex label={label} marker="gold">
        {SETTINGS_RUNS.map((run, runIndex) => (
          <React.Fragment key={run[0].id}>
            {runIndex > 0 && <ShellIndexRule />}
            {run.map((each) => (
              <ShellIndexPlace
                key={each.id}
                to={settingsPath(each.id)}
                label={t(each.labelKey, each.labelFallback)}
                note={
                  each.id === "logistics" && logisticsOpen
                    ? t("settings.nav.logistics_pending", "do uzupełnienia")
                    : undefined
                }
              />
            ))}
          </React.Fragment>
        ))}
      </ShellIndex>
    </>
  );

  const tabs: readonly RouteTabItem[] = SETTINGS_SECTIONS.map((each) => ({
    to: settingsPath(each.id),
    label: t(each.labelKey, each.labelFallback),
  }));
  const phoneTop = (
    <>
      <SettingsIdentity user={user} layout="phone" />
      <RouteTabs items={tabs} ariaLabel={label} className="mb-6" />
    </>
  );

  return (
    <PageTransition className="flex min-h-full flex-col">
      <ShellSheet index={index} phoneTop={phoneTop}>
        <motion.div
          key={section}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: DURATION.fast, ease: EASE.buttery }}
        >
          {renderSection(section)}
        </motion.div>
      </ShellSheet>
    </PageTransition>
  );
}
