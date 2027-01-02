/**
 * @file foundation-opening.ts
 * @description The film in /fundacja's opening. "Posłuchaj zespołu" starts it; when its first frame
 *  is there the name and the notes give way to it, and its whole sound drawn small is its progress
 *  bar. Stopping, reaching the end or scrolling away brings them back. Markup and styles:
 *  components/foundation/FoundationOpening.
 *
 *  THE BAR FOLLOWS ONE READING, `currentTime`. No Web Audio node, no playback rate and no
 *  corrective seek touch the film, because on iOS each of them breaks the sound. Between two
 *  readings the clock runs on by itself (an engine may refresh the reading only a few times a
 *  second), and it is written only where the visitor moves the progress bar.
 *
 *  THE FILM BEGINS PARTWAY THROUGH ITS FILE, at `data-from`. The clock, the bar and its slider count
 *  from there, and no road leads before it: not a seek, and not a press after the end, where the
 *  element itself would go back to the file's first second.
 *
 *  THE FILM IS MADE ON THE FIRST PRESS. A media element born in the server's markup dies when the
 *  page is reached through ClientRouter: it picks its source inside the parsed document, fails
 *  there and never retries. Made here it belongs to the live page, and a visitor who never presses
 *  downloads none of it.
 *
 *  THE OPENING IS COVERED, NOT SCROLLED AWAY. It holds still while the page's next part slides over it
 *  (`data-after-opening`), so a browser takes what stands in it for visible. That part's top says
 *  when the film is out of sight, and a focus that arrives by keyboard brings the opening back.
 *
 *  THE BOXES ARE THE STYLESHEET'S. The script reads where the button and the caption stand, so the
 *  button finds its place by the caption for every width and language.
 * @module scripts/foundation-opening
 */

import { formatTime } from "../islands/landing/video/formatTime";
import { AV1_MIME } from "../lib/videos";
import { drawWhole, sheetOf, type Inks } from "./film-lines";

/** At rest the name stands; loading, the film has been asked for; playing, it fills the window. */
type Phase = "rest" | "loading" | "playing";

/** The longest the clock runs on without a fresh reading, and the drift past which it jumps. */
const RUN_ON_S = 0.3;
const JUMP_S = 0.35;
const STEP_S = 5;
const PAGE_S = 30;
/** A seek stops short of the end, so dragging there does not end the film. */
const END_MARGIN_S = 0.25;
/** A hand trembles by a pixel or two while it presses; only a longer way is a drag. */
const DRAG_MIN_PX = 3;
/** Identity on the site's `voct:video-play` broadcast. */
const PLAYER_ID = "opening";

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

/** A box inside the opening, free of whatever transform is moving it. */
function boxIn(
  root: HTMLElement,
  el: HTMLElement,
): { left: number; top: number; width: number; height: number } {
  let left = 0;
  let top = 0;
  for (
    let node: HTMLElement | null = el;
    node && node !== root;
    node = node.offsetParent as HTMLElement | null
  ) {
    left += node.offsetLeft;
    top += node.offsetTop;
  }
  return { left, top, width: el.offsetWidth, height: el.offsetHeight };
}

export function setupFoundationOpening(root: HTMLElement): (() => void) | undefined {
  const find = <E extends HTMLElement>(name: string): E | null =>
    root.querySelector<E>(`[data-part="${name}"]`);
  const screen = find("screen");
  const whole = find<HTMLCanvasElement>("whole");
  const mark = find("mark");
  const caption = find("caption");
  const listen = find<HTMLButtonElement>("listen");
  const label = find("label");
  const clock = find("clock");
  const {
    film: src,
    filmAv1,
    filmTitle = "",
    filmAria = "",
    from: begins,
    end: ends,
    pause,
    unavailable,
    joiner = "",
  } = root.dataset;
  if (!screen || !whole || !mark || !caption || !listen || !label || !clock) return undefined;
  if (!src || !filmAv1 || !begins || !ends || !pause || !unavailable) return undefined;

  const from = Number(begins);
  const end = Number(ends);
  const length = end - from;
  const resting = label.textContent ?? "";
  const listeners = new AbortController();
  const { signal } = listeners;
  const inks: Inks = {
    ahead: getComputedStyle(root).color,
    heard: getComputedStyle(mark).backgroundColor,
  };

  let phase: Phase = "rest";
  let film: HTMLVideoElement | undefined;
  let av1Fails = false;
  let sheet = sheetOf(whole);
  let frame = 0;

  // ── The clock ───────────────────────────────────────────────────────────────────────────────
  let shown = from;
  let reading = from;
  let readAt = 0;
  let stalled = false;
  const second = (at: number): number => {
    if (!film || film.ended) return from;
    const fresh = film.currentTime;
    if (fresh !== reading) {
      reading = fresh;
      readAt = at;
    }
    const running = phase === "playing" && !film.paused && !film.seeking && !stalled;
    const next = reading + (running ? clamp((at - readAt) / 1000, 0, RUN_ON_S) : 0);
    // A fresh reading a hair behind the run-on would step the bar back; a seek is let through.
    shown = Math.abs(next - shown) > JUMP_S ? next : Math.max(shown, next);
    return shown;
  };

  // ── The bar and the button's place ──────────────────────────────────────────────────────────
  let drawnAt = -1;
  const measure = (): void => {
    sheet = sheetOf(whole);
    drawnAt = -1;
    const listenBox = boxIn(root, listen);
    const captionBox = boxIn(root, caption);
    // With the film on, the button stands beside the caption where they fit, over it on its edge
    // where they do not; the stylesheet moves it by this.
    const beside = captionBox.left + captionBox.width <= listenBox.left;
    const foot = beside ? captionBox.top + captionBox.height + 12 : captionBox.top + 4;
    const lift = foot - (listenBox.top + listenBox.height);
    const shift = beside ? 0 : captionBox.left - listenBox.left;
    root.style.setProperty("--listen-move", `${Math.round(shift)}px, ${Math.round(lift)}px`);
  };

  const tick = (at: number): void => {
    const now = second(at);
    // Its needle crosses a few pixels a second, so most frames would repaint the same picture.
    const place = sheet ? Math.round(((now - from) / length) * sheet.width * 2) : drawnAt;
    if (sheet && place !== drawnAt) {
      drawnAt = place;
      drawWhole(sheet, { from, now }, inks);
    }
    frame = phase === "playing" ? requestAnimationFrame(tick) : 0;
  };
  const wake = (): void => {
    if (!frame) frame = requestAnimationFrame(tick);
  };

  // ── The film ────────────────────────────────────────────────────────────────────────────────
  const say = (now: number): void => {
    const at = clamp(now - from, 0, length);
    clock.textContent =
      at > 0 || phase === "playing"
        ? `${formatTime(at)} / ${formatTime(length)}`
        : formatTime(length);
    whole.setAttribute("aria-valuenow", String(Math.round(at)));
    whole.setAttribute("aria-valuetext", `${formatTime(at)} ${joiner} ${formatTime(length)}`);
  };

  const enter = (next: Phase): void => {
    phase = next;
    root.dataset.phase = next;
    if (next === "rest") delete root.dataset.waiting;
    label.textContent = next === "rest" ? resting : pause;
    say(film && !film.ended ? film.currentTime : from);
    wake();
  };

  const wait = (waiting: boolean): void => {
    stalled = waiting;
    if (waiting && phase !== "rest") root.dataset.waiting = "";
    else delete root.dataset.waiting;
  };

  const makeFilm = (): HTMLVideoElement => {
    const video = document.createElement("video");
    video.playsInline = true;
    video.preload = "auto";
    video.setAttribute("aria-label", filmAria);
    const files = [
      { file: filmAv1, type: AV1_MIME },
      { file: src, type: "video/mp4" },
    ];
    for (const { file, type } of av1Fails ? files.slice(1) : files) {
      const source = document.createElement("source");
      source.src = file;
      source.type = type;
      video.append(source);
    }
    const on = (event: keyof HTMLMediaElementEventMap, run: () => void): void =>
      video.addEventListener(event, run, { signal });
    // The beginning is asked for before the file is known, so nothing before it is shown or heard,
    // and again once it is, for an engine that drops the first request. Not by `#t=` in the address:
    // WebKit's Windows build asks the server for a file of that name and is told there is none.
    video.currentTime = from;
    on("loadedmetadata", () => {
      if (video.currentTime < from) video.currentTime = from;
    });
    on("playing", () => {
      wait(false);
      if (!video.paused) enter("playing");
    });
    on("waiting", () => wait(true));
    on("seeked", () => {
      if (!video.paused) wait(false);
      say(video.currentTime);
      seekPending();
    });
    on("pause", () => enter("rest"));
    on("ended", () => {
      shown = from;
      enter("rest");
    });
    on("timeupdate", () => say(video.ended ? from : video.currentTime));
    // The films are uploaded to the host apart from the site, so one may be missing: each file that
    // will not load is reported by its `<source>`, and after the last there is nothing to play.
    video.lastElementChild?.addEventListener(
      "error",
      () => {
        enter("rest");
        label.textContent = unavailable;
        listen.disabled = true;
      },
      { signal },
    );
    // A film that breaks off (a lost connection, a frame that will not decode) is reported by the
    // element. The next press makes a new one, without AV1 where it was AV1 that failed.
    on("error", () => {
      if (video.error?.code === MediaError.MEDIA_ERR_DECODE) av1Fails = true;
      video.remove();
      film = undefined;
      shown = from;
      enter("rest");
    });
    video.addEventListener("click", stop, { signal });
    screen.append(video);
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: filmTitle,
        artist: "VoctEnsemble",
      });
    }
    return video;
  };

  const start = (): void => {
    film ??= makeFilm();
    if (film.ended) film.currentTime = from;
    enter("loading");
    wait(true);
    window.dispatchEvent(new CustomEvent("voct:video-play", { detail: { id: PLAYER_ID } }));
    film.play().catch(() => {
      // Refused, or stopped before it began; a film that will not load has said so by its `error`.
      if (phase === "loading" && !listen.disabled) enter("rest");
    });
  };
  function stop(): void {
    if (!film || film.paused) enter("rest");
    else film.pause();
  }
  listen.addEventListener("click", () => (phase === "rest" ? start() : stop()), { signal });
  // One sound at a time: a concert's recording started further down stops the film.
  window.addEventListener(
    "voct:video-play",
    (event) => {
      const other = event instanceof CustomEvent ? (event.detail as { id?: string } | null)?.id : undefined;
      if (other !== PLAYER_ID && phase !== "rest") stop();
    },
    { signal },
  );

  // ── The progress bar ────────────────────────────────────────────────────────────────────────
  // ONE PLACE, ONE SEEK. Each seek empties the decoder and stops the picture until the new place is
  // decoded, so a press asks once and its release adds nothing; a drag asks again only from a new
  // place and only after the last seek has landed, its latest place waiting in `pending`.
  let pending: number | undefined;
  const seek = (to: number): void => {
    if (!film) return;
    pending = undefined;
    film.currentTime = clamp(to, from, end - END_MARGIN_S);
    say(film.currentTime);
  };
  const seekPending = (): void => {
    if (pending !== undefined && !film?.seeking) seek(pending);
  };
  let askedX = 0;
  const seekToPointer = (event: PointerEvent): void => {
    askedX = event.clientX;
    const box = whole.getBoundingClientRect();
    pending = from + ((event.clientX - box.left) / box.width) * length;
    seekPending();
  };
  whole.addEventListener(
    "pointerdown",
    (event) => {
      if (event.button !== 0) return;
      whole.setPointerCapture(event.pointerId);
      seekToPointer(event);
    },
    { signal },
  );
  whole.addEventListener(
    "pointermove",
    (event) => {
      if (!whole.hasPointerCapture(event.pointerId)) return;
      if (Math.abs(event.clientX - askedX) >= DRAG_MIN_PX) seekToPointer(event);
    },
    { signal },
  );
  whole.addEventListener(
    "keydown",
    (event) => {
      const now = film?.currentTime ?? from;
      const to: Readonly<Record<string, number>> = {
        ArrowRight: now + STEP_S,
        ArrowUp: now + STEP_S,
        ArrowLeft: now - STEP_S,
        ArrowDown: now - STEP_S,
        PageUp: now + PAGE_S,
        PageDown: now - PAGE_S,
        Home: from,
        End: end,
      };
      const target = to[event.key];
      if (target === undefined) return;
      event.preventDefault();
      seek(target);
    },
    { signal },
  );

  // ── The page around it ──────────────────────────────────────────────────────────────────────
  // No sound from a place that is no longer on screen.
  const presence = new IntersectionObserver((entries) => {
    if (phase !== "rest" && entries.some((entry) => !entry.isIntersecting)) stop();
  });
  presence.observe(screen);

  const next = document.querySelector<HTMLElement>("[data-after-opening]");
  const covered = new IntersectionObserver(
    (entries) => {
      if (phase !== "rest" && entries.some((entry) => entry.isIntersecting)) stop();
    },
    { rootMargin: "0px 0px -99% 0px" },
  );
  if (next) covered.observe(next);

  let focusFrame = 0;
  root.addEventListener(
    "focusin",
    ({ target }) => {
      if (!next || !(target instanceof HTMLElement) || !target.matches(":focus-visible")) return;
      // After the browser's own scroll to the focus, which would otherwise have the last word.
      cancelAnimationFrame(focusFrame);
      focusFrame = requestAnimationFrame(() => {
        // The last place where nothing covers the opening; the sentence is whole there, and only
        // on the way to it is the link in it still unwritten.
        const clear = next.getBoundingClientRect().top + window.scrollY - window.innerHeight;
        const unwritten = target instanceof HTMLAnchorElement && window.scrollY < clear;
        if (window.scrollY > clear || unwritten) {
          window.scrollTo({ top: clear, behavior: "instant" });
        }
      });
    },
    { signal },
  );

  const settle = (): void => {
    measure();
    if (phase === "playing") wake();
  };
  const size = new ResizeObserver(settle);
  size.observe(root);
  size.observe(caption);
  // The caption's box is the font's.
  void document.fonts.ready.then(() => {
    if (!signal.aborted) settle();
  });
  settle();

  return () => {
    listeners.abort();
    presence.disconnect();
    covered.disconnect();
    cancelAnimationFrame(focusFrame);
    size.disconnect();
    cancelAnimationFrame(frame);
    film?.pause();
    if (film && "mediaSession" in navigator) navigator.mediaSession.metadata = null;
  };
}
