/**
 * @file donations.ts
 * @description Public donation initiation client. Posts to the Django Axepta BNP Paribas
 * adapter and returns the gateway redirect URL. Endpoint is intentionally public and
 * cookie-less so the SPA session CSRF token is not required.
 *
 *  THE DONOR RETURNS TO THE PAGE THEY GAVE FROM, in their own language: the vault's gift to this
 *  locale's landing, where its thank-you and retry overlays live; /fundacja's gift in place to the
 *  form's own block. The backend accepts only these paths (payments/serializers.py
 *  `DONATION_RETURN_PATHS`), because the value ends up in a URL the gateway redirects to.
 * @module islands/landing/api/donations
 */

import type { Locale } from "../../../i18n/config";
import { VAULT_CONFIG } from "../constants/vaultConfig";
import type { GiveCurrency } from "../constants/giveTiers";

const RETURN_PATHS = {
  landing: { pl: "/", en: "/en", fr: "/fr" },
  foundation: { pl: "/fundacja#wplata", en: "/en/fundacja#wplata", fr: "/fr/fundacja#wplata" },
} as const satisfies Record<string, Record<Locale, string>>;

/** Which page a donation form stands on, and so where the gateway sends the donor back. */
export type DonationReturnPage = keyof typeof RETURN_PATHS;

export interface DonationRequest {
  readonly email: string;
  readonly amount: number;
  readonly currency: GiveCurrency;
  /**
   * The language the donor was reading a second ago. The gateway's hosted page carries its own
   * language in the URL it hands back, so the backend rewrites that segment from this — otherwise
   * a reader of any locale meets whichever page the gateway happens to default to, which today is
   * English even for a Polish donor.
   */
  readonly locale: Locale;
  /** The page the form stands on; with `locale` it names the path the donor returns to. */
  readonly returnPage: DonationReturnPage;
}

export interface DonationResponse {
  readonly redirectUrl: string;
}

export class DonationInitiateError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "DonationInitiateError";
  }
}

export async function initiateDonation(payload: DonationRequest): Promise<DonationResponse> {
  let response: Response;
  try {
    response = await fetch(VAULT_CONFIG.api.initiateDonation, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      credentials: "omit",
      body: JSON.stringify({
        email: payload.email,
        amount: payload.amount,
        currency: payload.currency,
        locale: payload.locale,
        return_to: RETURN_PATHS[payload.returnPage][payload.locale],
      }),
    });
  } catch (cause) {
    throw new DonationInitiateError("Network error contacting donation endpoint", cause);
  }

  if (!response.ok) {
    throw new DonationInitiateError(`Donation initiate failed: HTTP ${response.status}`);
  }

  const data = (await response.json()) as Partial<DonationResponse>;
  if (typeof data.redirectUrl !== "string" || data.redirectUrl.length === 0) {
    throw new DonationInitiateError("Donation initiate response is missing redirectUrl");
  }
  return { redirectUrl: data.redirectUrl };
}
