/**
 * @file LocationPreview.tsx
 * @description The venue chip used everywhere OUTSIDE logistics - the schedule,
 * the dashboard, rehearsal rows, project cards. Hover or tap opens a portalled
 * card with a map, the address, and two distinct exits: the card itself opens
 * the venue on Google Maps, its footer opens a route to it. The card is a sheet
 * of paper laid over the page (opaque alabaster, square, `shadow-paper`), the
 * material of every record on the desk; nothing in it is gold, since it holds
 * neither the screen's primary action nor its current tab.
 *
 * The category line resolves through the shared dictionary, never the stored
 * enum code, and stands in sentence case: no capitals above a heading.
 * @module features/logistics/components/LocationPreview
 */

import React, { Suspense, lazy, useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import { MapPin, Navigation, ExternalLink } from "lucide-react";
import { useLocationResolver } from "../hooks/useLocationResolver";
import type {
  LocationDto,
  LocationReference,
  LocationReferenceDto,
} from "../types/logistics.dto";
import { Heading, Text, Caption } from "@/shared/ui/primitives/typography";
import { cn } from "@/shared/lib/utils";
import { getLocationCategoryOption } from "../constants/locationCategories";
import { buildDirectionsUrl, buildPlaceUrl } from "../lib/mapsLinks";

const VenueMiniMap = lazy(() =>
  import("./VenueMiniMap").then((m) => ({ default: m.VenueMiniMap })),
);

interface LocationPreviewProps {
  locationRef: LocationReference | null | undefined;
  fallback?: string;
  className?: string;
  variant?: "badge" | "minimal";
}

type ResolvedLocationPreview = LocationDto | LocationReferenceDto;

interface NormalizedLocationPreview {
  id: string;
  name: string;
  category: string | null;
  formattedAddress: string | null;
  googlePlaceId: string | null;
  latitude: number | null;
  longitude: number | null;
}

const isNodeTarget = (value: EventTarget | null): value is Node =>
  value instanceof Node;

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const parseCoordinate = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
};

const normalizeLocation = (
  location: ResolvedLocationPreview,
  fallbackLabel: string,
): NormalizedLocationPreview => ({
  id: location.id,
  name: isNonEmptyString(location.name) ? location.name : fallbackLabel,
  category: isNonEmptyString(location.category) ? location.category : null,
  formattedAddress: isNonEmptyString(location.formatted_address)
    ? location.formatted_address
    : null,
  googlePlaceId: isNonEmptyString(location.google_place_id)
    ? location.google_place_id
    : null,
  latitude: parseCoordinate(location.latitude),
  longitude: parseCoordinate(location.longitude),
});

export const LocationPreview = ({
  locationRef,
  fallback,
  className = "",
  variant = "badge",
}: LocationPreviewProps): React.JSX.Element => {
  const { t } = useTranslation();
  const { resolveLocation } = useLocationResolver();
  const location = resolveLocation(locationRef);

  const [isOpen, setIsOpen] = useState(false);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties>({});

  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const displayFallback =
    fallback || t("logistics.preview.unknown_location", "Nieznane miejsce");
  const normalizedLocation = location
    ? normalizeLocation(location, displayFallback)
    : null;

  const updatePosition = () => {
    if (!anchorRef.current) return;
    const rect = anchorRef.current.getBoundingClientRect();
    const POPOVER_WIDTH = 288;
    const MARGIN = 16;
    const isRightAligned =
      rect.left + POPOVER_WIDTH > window.innerWidth - MARGIN;

    setPopoverStyle({
      position: "fixed",
      top: `${rect.bottom + 8}px`,
      left: isRightAligned ? "auto" : `${rect.left}px`,
      right: isRightAligned ? `${window.innerWidth - rect.right}px` : "auto",
    });
  };

  useEffect(() => {
    if (isOpen) {
      updatePosition();
      window.addEventListener("scroll", updatePosition, true);
      window.addEventListener("resize", updatePosition);
    }
    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [isOpen]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target;
      if (!isNodeTarget(target)) {
        return;
      }

      if (
        anchorRef.current &&
        !anchorRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, []);

  const handleMouseEnter = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    setIsOpen(true);
  };

  const handleMouseLeave = () => {
    timeoutRef.current = setTimeout(() => setIsOpen(false), 300);
  };

  const mapsTarget = normalizedLocation
    ? {
        name: normalizedLocation.name,
        formattedAddress: normalizedLocation.formattedAddress,
        googlePlaceId: normalizedLocation.googlePlaceId,
        latitude: normalizedLocation.latitude,
        longitude: normalizedLocation.longitude,
      }
    : null;

  const openPlaceOnMaps = (event: React.BaseSyntheticEvent) => {
    event.stopPropagation();
    if (!mapsTarget) return;
    window.open(buildPlaceUrl(mapsTarget), "_blank", "noopener,noreferrer");
  };

  if (!normalizedLocation) {
    return (
      <Text
        as="span"
        size="sm"
        weight="medium"
        color="graphite"
        className={cn(
          "flex items-center gap-1.5 opacity-60",
          className,
        )}
      >
        <MapPin size={12} className="shrink-0" />
        <span className="truncate">{displayFallback}</span>
      </Text>
    );
  }

  const hasCoordinates =
    normalizedLocation?.latitude !== null &&
    normalizedLocation?.longitude !== null;

  // The stored value is an enum code, not a label - resolve it, or say nothing
  // more specific than "Miejsce".
  const categoryLabel = normalizedLocation?.category
    ? getLocationCategoryOption(t, normalizedLocation.category).label
    : t("logistics.preview.default_category", "Miejsce");

  // Hover darkens toward ink: the chip's hairline in the badge, the text inline.
  const anchorStyles =
    variant === "badge"
      ? "rounded-chip border border-hairline-strong px-2.5 py-1.5 hover:border-ethereal-ink/40 hover:text-ethereal-ink"
      : "bg-transparent p-0 hover:text-ethereal-ink";

  return (
    <>
      <button
        type="button"
        ref={anchorRef}
        onClick={() => setIsOpen(!isOpen)}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className={cn(
          // min-w-0 + max-w-full let the inner label actually truncate instead
          // of forcing the badge wider than its container (mobile overflow fix).
          "group flex min-w-0 max-w-full items-center gap-1.5 transition-colors",
          anchorStyles,
          className,
        )}
      >
        <MapPin
          size={12}
          className="shrink-0 text-ethereal-graphite transition-colors group-hover:text-ethereal-ink"
        />
        <Text as="span" size="sm" weight="medium" className="truncate text-inherit">
          {normalizedLocation?.name ?? displayFallback}
        </Text>
      </button>

      {/* THE ETHEREAL POPOVER (PORTALED) */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {isOpen && (
              <motion.div
                ref={popoverRef}
                onMouseEnter={handleMouseEnter}
                onMouseLeave={handleMouseLeave}
                // The transform as a whole string, so the entrance runs on the
                // compositor (WAAPI) instead of framer's per-axis main thread.
                initial={{ opacity: 0, transform: "translateY(-10px) scale(0.95)" }}
                animate={{ opacity: 1, transform: "translateY(0px) scale(1)" }}
                exit={{ opacity: 0, transform: "translateY(-5px) scale(0.95)" }}
                transition={{ duration: 0.4, ease: [0.25, 0.1, 0.25, 1] }}
                className="z-focus-trap flex w-72 cursor-pointer flex-col overflow-hidden bg-ethereal-alabaster shadow-paper"
                style={popoverStyle}
                onClick={openPlaceOnMaps}
              >
                <div className="relative z-0 h-32 w-full overflow-hidden">
                  {hasCoordinates ? (
                    <div className="group relative h-full w-full grayscale-[0.2] transition-all duration-700 hover:grayscale-0">
                      {/* Google Maps enters HERE and nowhere earlier. This chip is
                          on the dashboard, the schedule, every rehearsal row and
                          project card; the map behind it exists only inside this
                          portalled popover, and only for a venue that has
                          coordinates. Both the wrapper chunk and the SDK arrive
                          on the first hover that satisfies both — hence `lazy`,
                          not just a gated provider. `fallback={null}`: the frame
                          is already drawn, and a spinner inside a 128px tile that
                          resolves in one round trip is worse than the tile. */}
                      <Suspense fallback={null}>
                        <VenueMiniMap
                          locationId={normalizedLocation.id}
                          latitude={normalizedLocation.latitude ?? 0}
                          longitude={normalizedLocation.longitude ?? 0}
                        />
                      </Suspense>
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ethereal-ink/20 to-transparent mix-blend-multiply" />
                    </div>
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-ethereal-parchment">
                      <Text as="span" size="sm" color="muted">
                        {t("logistics.preview.no_map", "Brak współrzędnych")}
                      </Text>
                    </div>
                  )}
                </div>

                <div className="group/details relative z-20 flex flex-col gap-3 p-5">
                  <div>
                    <div className="mb-1 flex items-start justify-between">
                      <Text as="span" size="sm" color="muted">
                        {categoryLabel}
                      </Text>
                      <ExternalLink
                        size={12}
                        strokeWidth={1.5}
                        aria-hidden="true"
                        className="text-ethereal-graphite transition-colors group-hover/details:text-ethereal-ink"
                      />
                    </div>
                    <Heading as="h4" size="xl" weight="medium" className="leading-tight">
                      {normalizedLocation?.name ?? displayFallback}
                    </Heading>
                    <Caption color="graphite" className="mt-2 line-clamp-2 leading-relaxed">
                      {normalizedLocation?.formattedAddress}
                    </Caption>
                  </div>
                  {/* A separate exit, because it goes somewhere else: the card
                      opens the venue, this opens a route to it. */}
                  {mapsTarget && (
                    <a
                      href={buildDirectionsUrl(mapsTarget)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(event) => event.stopPropagation()}
                      className="group/route mt-2 flex items-center justify-between border-t border-hairline pt-4 text-ethereal-graphite transition-colors hover:text-ethereal-ink"
                    >
                      <Text as="span" size="sm" weight="medium" color="inherit">
                        {t("logistics.preview.get_directions", "Wyznacz trasę")}
                      </Text>
                      <Navigation
                        size={14}
                        strokeWidth={1.5}
                        aria-hidden="true"
                        className="transition-transform duration-700 group-hover/route:translate-x-1"
                      />
                    </a>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
};
