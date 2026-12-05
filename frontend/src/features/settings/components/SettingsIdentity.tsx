/**
 * @file SettingsIdentity.tsx
 * @description Whose settings these are, at the head of the settings' index:
 * the avatar (a click opens the picture editor), the name, the voice and role
 * joined by a comma ("Dyrygent, menedżer"), and the sign-in e-mail. In the index
 * column the name is set as a sheet's title is (Cormorant 500 at 30 px); on a
 * phone, where it stands over the sections' tabs, as a person's name in a row.
 * No card and no chips: it is the column's title, not a record on the page.
 * @module features/settings/components/SettingsIdentity
 */

import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera } from "lucide-react";

import { artistRoleLabel } from "@/shared/lib/voiceTypes";
import { cn } from "@/shared/lib/utils";
import type { VoiceType } from "@/shared/types";
import { Avatar } from "@/shared/ui/composites/Avatar";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import type { UserMeDTO } from "../types/settings.dto";
import { AvatarEditorModal } from "./AvatarEditorModal";

interface SettingsIdentityProps {
  readonly user: UserMeDTO | undefined;
  readonly layout: "index" | "phone";
}

const ROLE_LABELS: Record<string, { key: string; fallback: string }> = {
  MANAGER: { key: "settings.identity.roles.MANAGER", fallback: "menedżer" },
  ARTIST: { key: "settings.identity.roles.ARTIST", fallback: "artysta" },
  CREW: { key: "settings.identity.roles.CREW", fallback: "obsługa techniczna" },
};

export const SettingsIdentity = ({ user, layout }: SettingsIdentityProps): React.JSX.Element | null => {
  const { t } = useTranslation();
  const [editorOpen, setEditorOpen] = useState(false);

  if (!user) return null;

  const fullName = `${user.first_name ?? ""} ${user.last_name ?? ""}`.trim() || user.email;
  const role = user.profile?.role ? ROLE_LABELS[user.profile.role] : undefined;
  const voiceLabel = user.voice_type ? artistRoleLabel(t, user.voice_type as VoiceType, user.instrument) : null;
  const standing = [voiceLabel, role ? t(role.key, role.fallback) : null].filter(Boolean).join(", ");
  const avatarUrl = user.profile?.avatar_url ?? null;
  const isIndex = layout === "index";

  return (
    <div className={cn("flex min-w-0", isIndex ? "mb-7 flex-col gap-4" : "mb-5 items-center gap-3.5")}>
      <button
        type="button"
        onClick={() => setEditorOpen(true)}
        className="group relative shrink-0 self-start rounded-full outline-none focus-ring"
        aria-label={t("settings.avatar.edit_aria", "Zmień zdjęcie profilowe")}
      >
        <Avatar src={avatarUrl} name={fullName} size={isIndex ? "lg" : "md"} />
        <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-ink-on-inverse opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
          <Camera size={16} aria-hidden="true" />
        </span>
      </button>

      <div className="min-w-0">
        {isIndex ? (
          <Heading as="p" size={null} weight="medium" className="text-[30px] leading-[1.05] tracking-normal text-balance cover-wide:text-display-sm">
            {fullName}
          </Heading>
        ) : (
          <Text as="p" weight="medium" truncate className="block text-[15.5px]">
            {fullName}
          </Text>
        )}
        {standing && (
          <Text as="p" size="sm" className={cn(isIndex && "mt-2")}>
            {standing.charAt(0).toLocaleUpperCase() + standing.slice(1)}
          </Text>
        )}
        <Text as="p" size="sm" color="muted" className={cn("break-words", isIndex && !standing && "mt-2")}>
          {user.email}
        </Text>
      </div>

      <AvatarEditorModal isOpen={editorOpen} onClose={() => setEditorOpen(false)} hasAvatar={Boolean(avatarUrl)} />
    </div>
  );
};
