/**
 * @file SheetOverlay.tsx
 * @description The layer every side panel and dialog lies on: inside the
 * shell it covers the sheet and nothing else, under the cover's bar and within
 * its margins (`.ai/04` § Inside the sheet, "Overlays lie on the sheet").
 *
 * The shell hosts it (`useSheetOverlayHost`): a slot laid over the sheet's grid
 * cell, clipped to its corners, which the layer portals into. The veil darkens
 * the sheet only, 7 % under a panel (whose list is the reason for it) and 30 %
 * under a dialog. The cover stays live, so the Radix dialog is not modal there:
 * the page under the veil is `inert` instead, and focus moves between the
 * overlay and the cover. A click on the cover closes every open overlay and
 * goes where it was sent; when one holds typed work the click waits for the
 * shell's "Masz niezapisane zmiany!" and is replayed on discard. Outside the
 * shell (no host) the layer is the old modal one over the whole viewport.
 *
 * Every other way out (the veil, Escape, the surface's own close) goes through
 * the same question when `isDirty`, so a caller never draws its own. Focus
 * returns to whatever opened the overlay; an overlay opened from one that is
 * leaving at the same moment (the dossier's "Edytuj" opens the editor) goes
 * back to what opened that one.
 *
 * The layer is never transformed, so `fixed` overlays opened from inside
 * (`ConfirmModal`, `BottomSheet`, `Portal`, which portal into it through
 * `portalContainer.ts`) still measure from the viewport.
 * @module shared/ui/composites/SheetOverlay
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion, type Transition } from "framer-motion";
import { useTranslation } from "react-i18next";

import { BodyScrollLock } from "@/shared/lib/dom/useBodyScrollLock";
import { passEscapeOn, PortalContainerProvider } from "@/shared/lib/dom/portalContainer";
import { cn } from "@/shared/lib/utils";
import { ConfirmModal } from "./ConfirmModal";

/** What an open overlay tells the host: whether it holds typed work, and how
 *  to close it without asking. */
interface OverlayEntry {
  readonly isDirty: () => boolean;
  readonly close: () => void;
}

interface SheetOverlayHostValue {
  readonly slot: HTMLElement | null;
  readonly enter: (entry: OverlayEntry) => () => void;
}

const SheetOverlayHostContext = createContext<SheetOverlayHostValue | null>(null);

export const SheetOverlayHostProvider = SheetOverlayHostContext.Provider;

/** The attribute a surface carries (`data-overlay-surface=""`), so Escape
 *  inside an overlay opened above it (a confirmation in the layer) is passed
 *  on rather than closing it. */
const OVERLAY_SURFACE_ATTRIBUTE = "data-overlay-surface";

const LAYER_SELECTOR = "[data-sheet-overlay-layer]";
const CONTROL_SELECTOR = "a[href], button, [role='button'], [role='link'], [role='menuitem']";

/** The control a cover click landed on, to click again once it may go on. */
const replayable = (target: Element): HTMLElement | null => {
  const control = target.closest(CONTROL_SELECTOR) ?? target;
  return control instanceof HTMLElement ? control : null;
};

export interface SheetOverlayHost {
  /** For `SheetOverlayHostProvider`, around the shell's children. */
  readonly context: SheetOverlayHostValue;
  /** The slot's ref: an element laid over the sheet's cell, clipped to it. */
  readonly slotRef: (element: HTMLElement | null) => void;
  /** Whether an overlay is open: the shell sets its page `inert`. */
  readonly isCovered: boolean;
  /** The question a cover click asks over typed work; render it in the shell. */
  readonly confirm: React.JSX.Element;
}

/**
 * The shell's half. ``cover`` is the shell's root: a click inside it, outside
 * the slot, is a click on the cover (the page under the veil is inert and
 * cannot be clicked, and Radix popovers portal to the body, outside it).
 */
export const useSheetOverlayHost = (cover: HTMLElement | null): SheetOverlayHost => {
  const { t } = useTranslation();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [openCount, setOpenCount] = useState(0);
  // The cover click waiting on the question; its control is replayed on
  // discard (null when it held none, and the click is then only dropped).
  const [pending, setPending] = useState<{ readonly control: HTMLElement | null } | null>(null);
  const entries = useRef(new Set<OverlayEntry>());
  const replaying = useRef(false);

  const enter = useCallback((entry: OverlayEntry) => {
    entries.current.add(entry);
    setOpenCount((count) => count + 1);
    return () => {
      entries.current.delete(entry);
      setOpenCount((count) => count - 1);
    };
  }, []);

  useEffect(() => {
    if (openCount === 0 || !cover) return undefined;
    const onClick = (event: MouseEvent): void => {
      if (replaying.current) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || !cover.contains(target) || slot?.contains(target)) return;
      const open = [...entries.current];
      if (open.some((entry) => entry.isDirty())) {
        event.preventDefault();
        event.stopPropagation();
        setPending({ control: replayable(target) });
        return;
      }
      open.forEach((entry) => entry.close());
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [cover, openCount, slot]);

  const discard = (): void => {
    const target = pending?.control ?? null;
    setPending(null);
    [...entries.current].forEach((entry) => entry.close());
    if (target?.isConnected) {
      replaying.current = true;
      target.click();
      replaying.current = false;
    }
  };

  const context = useMemo(() => ({ slot, enter }), [slot, enter]);

  return {
    context,
    slotRef: setSlot,
    isCovered: openCount > 0,
    confirm: (
      <ConfirmModal
        isOpen={pending !== null}
        title={t("common.unsaved_title", "Masz niezapisane zmiany!")}
        description={t(
          "common.unsaved_desc",
          "Wprowadziłeś zmiany w formularzu, które nie zostały zapisane. Zamknięcie edytora spowoduje ich utratę.",
        )}
        onConfirm={discard}
        onCancel={() => setPending(null)}
      />
    ),
  };
};

/** What each open layer was opened from, and whether it is still open rather
 *  than leaving. */
interface LayerOrigin {
  readonly opener: React.RefObject<HTMLElement | null>;
  readonly isOpen: React.RefObject<boolean>;
}
const LAYER_ORIGINS = new WeakMap<Element, LayerOrigin>();

const VEIL: Transition = { duration: 0.2 };

export interface SheetOverlayProps {
  readonly isOpen: boolean;
  /** Closes the overlay. Called once a dirty overlay's discard is confirmed,
   *  or at once when nothing is typed. */
  readonly onClose: () => void;
  /** Typed work the overlay would lose: every way out asks first. */
  readonly isDirty?: boolean;
  /** A write in flight: the overlay stays until it settles. */
  readonly isBusy?: boolean;
  /** 7 % under a panel, 30 % under a dialog. */
  readonly veil: "panel" | "dialog";
  /** The surface renders a `Dialog.Description`, which names the dialog's
   *  description itself. */
  readonly isDescribed?: boolean;
  /** Where focus goes on close when the opener does not outlive the overlay
   *  (a popover's "add new" row). */
  readonly returnFocusId?: string;
  /** Where focus lands on open: the first control (default), or the dialog
   *  itself, for an overlay nobody opened (an invitation arriving on load),
   *  where focus on the close button would show its ring to a reader who
   *  never touched a key. Tab then enters the controls in order. */
  readonly focusOnOpen?: "control" | "dialog";
  /** The surface: a motion element positioned in the layer, carrying
   *  `data-overlay-surface=""`, with a `Dialog.Title` inside. */
  readonly children: React.ReactNode;
}

export const SheetOverlay = ({
  isOpen,
  onClose,
  isDirty = false,
  isBusy = false,
  veil,
  isDescribed = false,
  returnFocusId,
  focusOnOpen = "control",
  children,
}: SheetOverlayProps): React.JSX.Element => {
  const { t } = useTranslation();
  const host = useContext(SheetOverlayHostContext);
  const slot = host?.slot ?? null;
  const inSheet = slot !== null;
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const openerRef = useRef<HTMLElement | null>(null);

  // The exit renders the last open frame, whose handlers would still ask to
  // close an overlay that is already leaving.
  const isOpenRef = useRef(isOpen);
  const isDirtyRef = useRef(isDirty);
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    isOpenRef.current = isOpen;
    isDirtyRef.current = isDirty;
    onCloseRef.current = onClose;
  }, [isOpen, isDirty, onClose]);

  useEffect(() => {
    if (!isOpen || !host) return undefined;
    return host.enter({
      isDirty: () => isDirtyRef.current,
      close: () => onCloseRef.current(),
    });
  }, [host, isOpen]);

  const requestClose = (): void => {
    if (!isOpenRef.current || isBusy) return;
    if (isDirty) {
      setIsAsking(true);
      return;
    }
    onClose();
  };

  const setLayerElement = (element: HTMLDivElement | null): void => {
    setLayer(element);
    if (element) LAYER_ORIGINS.set(element, { opener: openerRef, isOpen: isOpenRef });
  };

  return (
    <Dialog.Root
      open={isOpen}
      modal={!inSheet}
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <AnimatePresence>
        {isOpen && (
          <Dialog.Portal forceMount container={slot ?? undefined}>
            <Dialog.Content
              forceMount
              ref={setLayerElement}
              data-sheet-overlay-layer=""
              {...(isDescribed ? {} : { "aria-describedby": undefined })}
              onOpenAutoFocus={(event) => {
                // Focus has not moved yet: this is what opened the overlay.
                const active =
                  document.activeElement instanceof HTMLElement ? document.activeElement : null;
                const origin = active?.closest(LAYER_SELECTOR);
                const from = origin ? LAYER_ORIGINS.get(origin) : undefined;
                openerRef.current = from && !from.isOpen.current ? from.opener.current : active;
                if (focusOnOpen === "dialog" && event.currentTarget instanceof HTMLElement) {
                  // The layer is the `role="dialog"` element, focusable by
                  // script: focus on it announces the title.
                  event.preventDefault();
                  event.currentTarget.focus({ preventScroll: true });
                }
              }}
              onCloseAutoFocus={(event) => {
                // Radix returns focus to a `Dialog.Trigger`, and a list row is
                // not one.
                event.preventDefault();
                const opener = returnFocusId
                  ? document.getElementById(returnFocusId)
                  : openerRef.current;
                openerRef.current = null;
                if (opener?.isConnected) opener.focus({ preventScroll: true });
              }}
              // Outside the layer is the cover, which the host answers, or a
              // toast on the body; neither closes the overlay through Radix.
              onInteractOutside={(event) => event.preventDefault()}
              onEscapeKeyDown={(event) => {
                const target = event.target;
                const inOverlayAbove =
                  target instanceof Element &&
                  target !== layer &&
                  layer?.contains(target) === true &&
                  target.closest(`[${OVERLAY_SURFACE_ATTRIBUTE}]`) === null;
                if (inOverlayAbove || isAsking) passEscapeOn(event);
              }}
              className={cn(
                "outline-none",
                inSheet ? "pointer-events-auto absolute inset-0" : "fixed inset-0 z-focus-trap",
              )}
            >
              <PortalContainerProvider value={layer}>
                {!inSheet && <BodyScrollLock />}
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={VEIL}
                  onClick={requestClose}
                  className={cn(
                    "absolute inset-0",
                    veil === "panel" ? "bg-surface-inverse/7" : "bg-surface-inverse/30",
                  )}
                  aria-hidden="true"
                />
                {children}
                <ConfirmModal
                  isOpen={isAsking}
                  title={t("common.unsaved_title", "Masz niezapisane zmiany!")}
                  description={t(
                    "common.unsaved_desc",
                    "Wprowadziłeś zmiany w formularzu, które nie zostały zapisane. Zamknięcie edytora spowoduje ich utratę.",
                  )}
                  onConfirm={() => {
                    setIsAsking(false);
                    onClose();
                  }}
                  onCancel={() => setIsAsking(false)}
                />
              </PortalContainerProvider>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
};
