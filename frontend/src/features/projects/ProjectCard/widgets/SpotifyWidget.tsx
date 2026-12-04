/**
 * @file SpotifyWidget.tsx
 * @description The project's reference playlist, as the concert day's page
 * reads it under its own heading (the caller's). The third-party embed, which
 * sets Spotify's cookies and phones home, is never loaded until the reader
 * consents (RODO); the link out to Spotify stands without loading anything.
 * The consent is shared and revocable in Settings → Privacy, so it is asked
 * once. Neither act is gold: nothing here waits for the singer.
 * @module features/projects/ProjectCard/widgets/SpotifyWidget
 */

import React from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, PlayCircle } from "lucide-react";

import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import {
  setSpotifyConsent,
  useSpotifyConsent,
} from "@/shared/lib/consent/spotifyConsent";

interface SpotifyWidgetProps {
  readonly playlistUrl: string;
}

const normalizeUrl = (url?: string | null): string | null => {
  if (!url) return null;
  return url.startsWith("http") ? url : `https://${url}`;
};

const getSpotifyEmbedUrl = (url?: string | null): string | null => {
  const normalizedUrl = normalizeUrl(url);
  if (!normalizedUrl) return null;

  try {
    const spotifyUrl = new URL(normalizedUrl);

    if (spotifyUrl.hostname !== "open.spotify.com") {
      return null;
    }

    const [, resourceType = "", resourceId = ""] =
      spotifyUrl.pathname.split("/");
    const supportedResourceTypes = new Set([
      "album",
      "episode",
      "playlist",
      "show",
      "track",
    ]);

    if (!supportedResourceTypes.has(resourceType) || !resourceId) {
      return null;
    }

    return `https://open.spotify.com/embed/${resourceType}/${resourceId}?utm_source=generator`;
  } catch {
    return null;
  }
};

export function SpotifyWidget({ playlistUrl }: SpotifyWidgetProps): React.JSX.Element {
  const { t } = useTranslation();
  const embedUrl = getSpotifyEmbedUrl(playlistUrl);
  const externalUrl = normalizeUrl(playlistUrl);
  const consented = useSpotifyConsent();

  const openOutside = externalUrl && (
    <Button asChild variant="outline" casing="sentence" className="h-11 md:h-10 md:py-0">
      <a href={externalUrl} target="_blank" rel="noopener noreferrer">
        <ExternalLink size={14} aria-hidden="true" />
        {t("projects.spotify.open_external", "Otwórz w Spotify")}
      </a>
    </Button>
  );

  // A link Spotify cannot embed (a profile, another host) is still a link.
  if (!embedUrl) return <div className="flex">{openOutside}</div>;

  if (consented) {
    return (
      <div className="flex flex-col gap-3">
        <iframe
          src={embedUrl}
          title={t("projects.spotify.iframe_title", "Playlista Spotify")}
          width="100%"
          height="152"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
          className="block h-38 rounded-control border-0"
        />
        <div className="flex">{openOutside}</div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Text as="p" size="sm" color="graphite" className="max-w-prose">
        {t(
          "projects.spotify.consent_note",
          "Wbudowany odtwarzacz łączy się z serwerami Spotify (pliki cookie i dane). Załaduje się dopiero po Twojej zgodzie.",
        )}
      </Text>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          casing="sentence"
          className="h-11 md:h-10 md:py-0"
          onClick={() => setSpotifyConsent(true)}
          leftIcon={<PlayCircle size={14} aria-hidden="true" />}
        >
          {t("projects.spotify.load_player", "Załaduj odtwarzacz")}
        </Button>
        {openOutside}
      </div>
    </div>
  );
}
