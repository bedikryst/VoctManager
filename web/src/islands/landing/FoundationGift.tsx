/**
 * @file FoundationGift.tsx
 * @description The one-off online gift as /fundacja sets it in the page: the vault's give form
 *  without the vault, and the gateway's answer when the donor comes back. Spec:
 *  docs/specs/web-foundation-build-2026-12.md § 5.
 *
 *  THE DONOR COMES BACK TO THIS BLOCK. The form posts `returnPage: "foundation"`, so the gateway
 *  returns to this locale's /fundacja with `?donated=success|failure` and the block's own anchor
 *  (`#wplata`). On success the form gives way to the thanks; on failure the apology stands above
 *  the form, which is the retry, with the transfer details just above it as the other road. The
 *  query is then taken off the address, so a reload or a shared link does not repeat the answer.
 *
 *  THE FORM IS THE GIVER'S SENTENCE. The vault's form in its sentence dress ("Wpłacam 50 zł /
 *  100 zł / 200 zł albo inną kwotę"), which only this page asks for.
 *
 *  THE WORDS ARE THE VAULT'S. The thanks and the apology are the vault's result copy, already on
 *  the desk in three locales, read as plain sentences: the overlays' two-line titles are joined,
 *  and the ensemble's "Twój głos dołączył do chóru." is left to the landing.
 * @module islands/landing/FoundationGift
 */

import { useEffect, useState } from "react";

import type { Locale } from "../../i18n/config";
import { GOALS, track } from "../../lib/plausible";
import { Typo } from "./lib/Typo";
import { VaultCopyProvider, type VaultCopyBundle } from "./vault/copyContext";
import { GiveForm } from "./vault/GiveForm";

interface FoundationGiftProps {
  readonly lang: Locale;
  /** `lib/vaultCopy` for this locale, resolved at build. */
  readonly copy: VaultCopyBundle;
}

type Outcome = "success" | "failure";

export function FoundationGift({ lang, copy }: FoundationGiftProps): React.JSX.Element {
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    const donated = new URLSearchParams(window.location.search).get("donated");
    if (donated !== "success" && donated !== "failure") return;
    if (donated === "success") track(GOALS.donation);
    const url = new URL(window.location.href);
    url.searchParams.delete("donated");
    url.searchParams.delete("donation");
    try {
      // The router's own entry state is kept: Astro's ClientRouter reads it on back and forward.
      history.replaceState(history.state, "", url.toString());
    } catch {
      /* a browser that refuses leaves the query in the address; the answer still shows */
    }
    setOutcome(donated);
  }, []);

  const { gratitude, failure } = copy.vault;

  return (
    <VaultCopyProvider lang={lang} copy={copy}>
      {outcome === "success" ? (
        <Typo locale={lang}>
          <div className="give-outcome" role="status">
            <p className="give-outcome-title">{gratitude.strap}</p>
          </div>
        </Typo>
      ) : (
        <>
          {outcome === "failure" ? (
            <Typo locale={lang}>
              <div className="give-outcome is-failure" role="alert">
                <p className="give-outcome-title">{`${failure.title1} ${failure.title2}`}</p>
                <p className="give-outcome-body">{failure.strap}</p>
              </div>
            </Typo>
          ) : null}
          <GiveForm returnPage="foundation" asSentence />
        </>
      )}
    </VaultCopyProvider>
  );
}
