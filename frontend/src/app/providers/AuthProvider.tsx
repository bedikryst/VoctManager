/**
 * @file AuthProvider.tsx
 * @description Authentication Context Provider.
 * Manages global authentication state, JWT lifecycle, and user profile data.
 * Exposes a custom hook (useAuth) to protect routes and conditionally render UI.
 * @module context/AuthContext
 */

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  type ReactNode,
} from "react";
import { isAxiosError } from "axios";
import { useQueryClient } from "@tanstack/react-query";
import api, { type AuthRequestConfig } from "@/shared/api/api";
import { clearPersistedQueryCache } from "@/shared/api/queryPersistence";
import { claimOfflineState, clearAllOffline } from "@/shared/offline/offlineClient";
import { changeAppLanguage } from "@/shared/config/i18n";
import type {
  AuthProfile,
  AuthUser,
  VocalRangeProposal,
} from "@/shared/auth/auth.types";
import { settingsKeys } from "@/features/settings/api/settings.queries";
import type { UserMeDTO } from "@/features/settings/types/settings.dto";
import { notificationKeys } from "@/features/notifications/api/notifications.queries";
import { clearPushTray } from "@/features/notifications/lib/pushTray";
import { parseApiError, type ApiErrorKind } from "@/shared/api/errors";

interface UserIdentityResponse {
  id: string | number;
  email: string;
  first_name?: string;
  last_name?: string;
  voice_type?: string | null;
  voice_type_display?: string | null;
  instrument?: string | null;
  profile?: AuthProfile | null;
}

interface ArtistSelfResponse {
  id: string | number;
  username?: string;
  email?: string;
  first_name?: string;
  last_name?: string;
  voice_type?: string | null;
  voice_type_display?: string | null;
  instrument?: string | null;
  profile?: AuthProfile | null;
  /** The singer's own range proposal. Me and Detailed both carry it, so it is
   *  here for a singer and for a manager with an artist profile alike. */
  proposed_tessitura_low?: number | null;
  proposed_tessitura_high?: number | null;
  proposed_extreme_low?: number | null;
  proposed_extreme_high?: number | null;
  vocal_range_comment?: string;
  vocal_range_proposed_at?: string | null;
}

const toVocalRangeProposal = (
  artist: ArtistSelfResponse,
): VocalRangeProposal => ({
  tessitura_low: artist.proposed_tessitura_low ?? null,
  tessitura_high: artist.proposed_tessitura_high ?? null,
  extreme_low: artist.proposed_extreme_low ?? null,
  extreme_high: artist.proposed_extreme_high ?? null,
  comment: artist.vocal_range_comment ?? "",
  proposed_at: artist.vocal_range_proposed_at ?? null,
});

export interface LoginResponse {
  success: boolean;
  /**
   * An i18n key, never a server sentence. The token endpoint answers a failed
   * sign-in with SimpleJWT's own English copy, and by design it cannot tell
   * "wrong password" from "never activated" without disclosing which accounts
   * exist — so the threshold owns the words. The transport outcome picks the
   * key; the login page says it in the member's language.
   */
  errorKey?: string;
}

const LOGIN_ERROR_KEYS: Partial<Record<ApiErrorKind, string>> = {
  auth: "auth.login.errors.bad_credentials",
  validation: "auth.login.errors.bad_credentials",
  domain: "auth.login.errors.bad_credentials",
  rate_limit: "auth.login.errors.too_many_attempts",
  offline: "auth.login.errors.offline",
  network: "auth.login.errors.unavailable",
  server: "auth.login.errors.unavailable",
};

export interface AuthContextType {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<LoginResponse>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

/**
 * Exported so the flow-test harness can seat a session without a live token
 * endpoint. `useAuth` resolves this context by identity, so a look-alike
 * provider cannot stand in for it. Application code reads the session through
 * `useAuth` and never touches the context directly.
 */
export const AuthContext = createContext<AuthContextType | null>(null);

/**
 * Identity probes must stay silent (no hard redirect to /panel/login — the router
 * decides what an unauthenticated visitor sees) but they must NOT opt out of the
 * token refresh. This is the only request that establishes the session on a cold
 * start, and the access cookie lives 15 minutes against a 30-day refresh cookie:
 * skipping the refresh here would sign out every member whose app was closed
 * longer than the access window, with a valid refresh token still in the jar.
 */
const sessionProbeConfig: AuthRequestConfig = {
  skipAuthRedirect: true,
};

const fetchArtistSelf = async (): Promise<ArtistSelfResponse | null> => {
  try {
    const response = await api.get<ArtistSelfResponse>(
      "/api/artists/me/",
      sessionProbeConfig,
    );

    return response.status === 204 || !response.data ? null : response.data;
  } catch (error: unknown) {
    if (
      isAxiosError(error) &&
      (error.response?.status === 404 || error.response?.status === 204)
    ) {
      return null;
    }

    console.warn("Artist self profile was unavailable during auth bootstrap.", error);
    return null;
  }
};

const buildAuthUser = async (): Promise<AuthUser> => {
  const [identityResponse, artistResponse] = await Promise.all([
    api.get<UserIdentityResponse>("/api/users/me/", sessionProbeConfig),
    fetchArtistSelf(),
  ]);

  return {
    id: identityResponse.data.id,
    email: identityResponse.data.email || artistResponse?.email || "",
    username: artistResponse?.username,
    first_name:
      identityResponse.data.first_name || artistResponse?.first_name || "",
    last_name:
      identityResponse.data.last_name || artistResponse?.last_name || "",
    artist_profile_id: artistResponse?.id ?? null,
    voice_type: identityResponse.data.voice_type ?? artistResponse?.voice_type,
    voice_type_display:
      identityResponse.data.voice_type_display ??
      artistResponse?.voice_type_display,
    instrument: identityResponse.data.instrument ?? artistResponse?.instrument ?? null,
    profile: identityResponse.data.profile ?? artistResponse?.profile ?? null,
    vocal_range_proposal: artistResponse
      ? toVocalRangeProposal(artistResponse)
      : null,
  };
};

const toUserMeDTO = (user: AuthUser): UserMeDTO => ({
  id: user.id,
  email: user.email,
  first_name: user.first_name ?? "",
  last_name: user.last_name ?? "",
  voice_type: user.voice_type ?? null,
  voice_type_display: user.voice_type_display ?? null,
  instrument: user.instrument ?? null,
  profile: user.profile
    ? {
        role: user.profile.role,
        is_manager: user.profile.is_manager,
        is_artist: user.profile.is_artist,
        is_crew: user.profile.is_crew,
        avatar_url: user.profile.avatar_url ?? null,
        avatar_thumb_url: user.profile.avatar_thumb_url ?? null,
        phone_number: user.profile.phone_number ?? "",
        language: user.profile.language ?? "pl",
        pitch_notation: user.profile.pitch_notation ?? "",
        timezone: user.profile.timezone ?? "UTC",
        salutation: user.profile.salutation ?? "N",
        clothing_size: user.profile.clothing_size ?? "",
        shoe_size: user.profile.shoe_size ?? "",
        height_cm: user.profile.height_cm ?? null,
        calendar_token: user.profile.calendar_token ?? "",
        season_calendar: user.profile.season_calendar ?? null,
      }
    : null,
});

const primeSessionIdentityCache = (
  queryClient: ReturnType<typeof useQueryClient>,
  user: AuthUser,
): void => {
  queryClient.setQueryData<UserMeDTO>(settingsKeys.data, toUserMeDTO(user));
};

/**
 * Binds the device to the account just resolved, before `setUser` lets the
 * shell mount and drain the offline queue. A session that ended without a
 * logout leaves its queue, downloads and query snapshot behind; when someone
 * else signs in next, all of it goes, so nothing of the previous account is
 * replayed in their name or painted on their screens.
 */
const claimDevice = async (
  queryClient: ReturnType<typeof useQueryClient>,
  user: AuthUser,
  signedIn: boolean,
): Promise<void> => {
  const wiped = await claimOfflineState(String(user.id), { signedIn });
  if (!wiped) return;
  queryClient.clear();
  await clearPersistedQueryCache().catch(() => undefined);
};

export const AuthProvider = ({
  children,
}: {
  children: ReactNode;
}): React.JSX.Element => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const queryClient = useQueryClient();

  useEffect(() => {
    const userLang = user?.profile?.language;
    if (userLang) {
      // The authenticated user's stored preference is the source of truth for the
      // language they read the app in AND the language their notifications arrive
      // in — adopt it on login/refresh so the two never diverge.
      changeAppLanguage(userLang);
    }
  }, [user?.profile?.language]);

  useEffect(() => {
    const checkAuth = async () => {
      try {
        const authUser = await buildAuthUser();
        await claimDevice(queryClient, authUser, false);
        primeSessionIdentityCache(queryClient, authUser);
        setUser(authUser);
      } catch (error: unknown) {
        setUser(null);
        console.info(
          "Authentication check completed: User is unauthenticated.",
        );
      } finally {
        setIsLoading(false);
      }
    };

    checkAuth();
  }, [queryClient]);

  const refreshUser = async () => {
    try {
      const freshUser = await buildAuthUser();
      primeSessionIdentityCache(queryClient, freshUser);
      setUser(freshUser);
    } catch (error) {
      console.error("Failed to refresh user session data", error);
    }
  };

  const login = async (
    email: string,
    password: string,
  ): Promise<LoginResponse> => {
    try {
      await api.post("/api/token/", { email, password });
      const authUser = await buildAuthUser();
      await claimDevice(queryClient, authUser, true);
      primeSessionIdentityCache(queryClient, authUser);
      setUser(authUser);

      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: notificationKeys.lists(),
          exact: true,
        }),
        queryClient.invalidateQueries({
          queryKey: notificationKeys.unreadCount(),
          exact: true,
        }),
      ]);

      return { success: true };
    } catch (error: unknown) {
      const { kind } = parseApiError(error);
      return {
        success: false,
        errorKey: LOGIN_ERROR_KEYS[kind] ?? "auth.login.errors.unexpected",
      };
    }
  };

  const logout = async () => {
    try {
      await api.post("/api/logout/");
    } catch (error: unknown) {
      console.error("Logout process encountered an error:", error);
    } finally {
      setUser(null);
      queryClient.clear();
      // Drop every offline trace too — query snapshot, downloaded scores/audio
      // and any queued writes — so nothing leaks to the next user on a shared
      // device. The snapshot lives in IndexedDB and the downloads in Cache
      // Storage, and neither delete is durable until it completes: awaited,
      // because the navigation below would otherwise be free to tear the page
      // down mid-delete. A failure must still land the user on /panel/login — a
      // stuck logout leaves them signed in, the worse of the two outcomes.
      // Neither call rejects.
      await clearPersistedQueryCache().catch(() => undefined);
      await clearAllOffline();
      // The tray entries and the app-icon count are this user's too. Awaited so
      // the navigation cannot cut it short; it never throws.
      await clearPushTray();
      // The tab's session memory (the shell's places, the project list's
      // filters) holds this user's addresses; the tab outlives the session.
      try {
        window.sessionStorage.clear();
      } catch {
        // Storage refused: the places are keyed by the account anyway.
      }
      window.location.href = "/panel/login";
    }
  };

  const value: AuthContextType = {
    user,
    isAuthenticated: !!user,
    isLoading,
    login,
    logout,
    refreshUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
