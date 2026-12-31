/**
 * @file foundation-opening.ts
 * @description /fundacja's opening: the film's sound drawn as lines into the mark's stem, and the
 *  film itself. At rest the lines stand still. "Posłuchaj zespołu" starts the film; when its first
 *  frame is there the name gives way to it, the lines move with the sound under it, and the whole
 *  recording drawn small is its progress bar. Stopping, reaching the end or scrolling away brings
 *  the name back. Markup and styles: components/foundation/FoundationOpening.
 *
 *  THE LINES FOLLOW ONE READING, `currentTime`. No Web Audio node, no playback rate and no
 *  corrective seek touch the film, because on iOS each of them breaks the sound. Between two
 *  readings the clock runs on by itself (an engine may refresh the reading only a few times a
 *  second), and it is written only where the visitor moves the progress bar.
 *
 *  THE FILM IS MADE ON THE FIRST PRESS. A media element born in the server's markup dies when the
 *  page is reached through ClientRouter: it picks its source inside the parsed document, fails
 *  there and never retries. Made here it belongs to the live page, and a visitor who never presses
 *  downloads none of it.
 *
 *  THE BOXES ARE THE STYLESHEET'S. The script reads where the mark, the name and the controls
 *  stand and draws to them, so the drawing holds for every width and language.
 * @module scripts/foundation-opening
 */

import { formatTime } from "../islands/landing/video/formatTime";
import { AV1_MIME } from "../lib/videos";
import { drawPassing, drawWhole, sheetOf, type Inks } from "./film-lines";

/** At rest the name stands; loading, the film has been asked for; playing, it fills the window. */
type Phase = "rest" | "loading" | "playing";

/** Seconds of sound between the needle and the right edge, on a phone and on a wider window. */
const SPAN_NARROW = 9;
const SPAN_WIDE = 22;
const NARROW = 720;
/** The entrance: the lines are drawn from the stem outwards once the mark stands. */
const DRAW_DELAY_MS = 250;
const DRAW_MS = 2600;
/** Air between the bar over the opening and the highest line. */
const UNDER_BAR = 8;
/** Under this height the film's faces reach down to the controls: the lines sink away there, and the
 *  progress bar carries the drawing alone. */
const LOW_WINDOW = 480;
/** How fast the lines settle between the name's place and the film's. */
const SETTLE_MS = 230;
/** The longest the clock runs on without a fresh reading, and the drift past which it jumps. */
const RUN_ON_S = 0.3;
const JUMP_S = 0.35;
const STEP_S = 5;
const PAGE_S = 30;
/** A seek stops short of the end, so dragging there does not end the film. */
const END_MARGIN_S = 0.25;
/** A hand trembles by a pixel or two while it presses; only a longer way is a drag. */
const DRAG_MIN_PX = 3;
/** The stem keeps this width where the mark is too small to carry its own. */
const STEM_MIN = 1.25;
/** The mark's stem in its drawing (public/voct-mark.svg): its width by the mark's width, and its
 *  foot by the mark's height. */
const MARK_STEM_WIDTH = 0.013;
const MARK_STEM_FOOT = 0.8995;

interface Places {
  readonly needle: number;
  readonly stem: number;
  /** The lines' band and the stem's foot, beside the name and under the film. */
  readonly rest: { readonly top: number; readonly bottom: number; readonly foot: number };
  readonly film: { readonly top: number; readonly bottom: number; readonly foot: number };
}

const between = (from: number, to: number, share: number): number => from + (to - from) * share;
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
  const linesCanvas = find<HTMLCanvasElement>("lines");
  const whole = find<HTMLCanvasElement>("whole");
  const mark = find("mark");
  const name = find("name");
  const caption = find("caption");
  const listen = find<HTMLButtonElement>("listen");
  const label = find("label");
  const clock = find("clock");
  const {
    film: src,
    filmAv1,
    filmTitle = "",
    filmAria = "",
    duration: length,
    pause,
    unavailable,
    joiner = "",
  } = root.dataset;
  if (
    !screen ||
    !linesCanvas ||
    !whole ||
    !mark ||
    !name ||
    !caption ||
    !listen ||
    !label ||
    !clock
  )
    return undefined;
  if (!src || !filmAv1 || !length || !pause || !unavailable) return undefined;

  const duration = Number(length);
  const resting = label.textContent ?? "";
  const listeners = new AbortController();
  const { signal } = listeners;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const style = getComputedStyle(root);
  const inks: Inks = { ahead: style.color, heard: getComputedStyle(mark).backgroundColor };

  let phase: Phase = "rest";
  let film: HTMLVideoElement | undefined;
  let av1Fails = false;
  let sheet = sheetOf(linesCanvas);
  let wholeSheet = sheetOf(whole);
  let places: Places | undefined;
  let frame = 0;
  let lastFrame = 0;
  /** 0 while the lines stand over the name, 1 under the film. */
  let lowered = 0;
  const composed = still || root.dataset.entrance !== "play";
  const drawnFrom = composed ? -Infinity : performance.now() + DRAW_DELAY_MS;

  // ── The clock ───────────────────────────────────────────────────────────────────────────────
  let shown = 0;
  let reading = 0;
  let readAt = 0;
  let stalled = false;
  const second = (at: number): number => {
    if (!film || film.ended) return 0;
    const fresh = film.currentTime;
    if (fresh !== reading) {
      reading = fresh;
      readAt = at;
    }
    const running = phase === "playing" && !film.paused && !film.seeking && !stalled;
    const next = reading + (running ? clamp((at - readAt) / 1000, 0, RUN_ON_S) : 0);
    // A fresh reading a hair behind the run-on would step the lines back; a seek is let through.
    shown = Math.abs(next - shown) > JUMP_S ? next : Math.max(shown, next);
    return shown;
  };

  // ── The drawing ─────────────────────────────────────────────────────────────────────────────
  const measure = (): void => {
    sheet = sheetOf(linesCanvas);
    wholeSheet = sheetOf(whole);
    const height = root.clientHeight;
    const markBox = boxIn(root, mark);
    // Across, to the fraction of a pixel, so the stem meets the mark's own; nothing moves the mark
    // sideways, while the film moves it down.
    const markAcross = mark.getBoundingClientRect();
    const rootLeft = root.getBoundingClientRect().left;
    const nameBox = boxIn(root, name);
    const listenBox = boxIn(root, listen);
    const captionBox = boxIn(root, caption);

    // With the film on, the button stands beside the caption where they fit, over it on its edge
    // where they do not; the stylesheet moves it by this.
    const beside = captionBox.left + captionBox.width <= listenBox.left;
    const listenFoot = beside ? captionBox.top + captionBox.height + 12 : captionBox.top + 4;
    const lift = listenFoot - (listenBox.top + listenBox.height);
    const shift = beside ? 0 : captionBox.left - listenBox.left;
    root.style.setProperty("--listen-move", `${Math.round(shift)}px, ${Math.round(lift)}px`);

    const filmBand = height < LOW_WINDOW ? 0 : clamp(height * 0.18, 88, 190);
    const filmFoot = Math.min(listenBox.top + lift, captionBox.top) - 6;
    // Where the mark carries a stem of its own the lines' stops on it; a hairline one is drawn over.
    const ownStem = markAcross.width * MARK_STEM_WIDTH;
    const nameSize = Number.parseFloat(getComputedStyle(name).fontSize);
    const barFoot = Number.parseFloat(getComputedStyle(root).paddingTop);
    places = {
      needle: markAcross.left - rootLeft + markAcross.width / 2,
      stem: Math.max(STEM_MIN, ownStem),
      rest: {
        top: Math.max(height * 0.1, barFoot + UNDER_BAR),
        bottom: nameBox.top - nameSize * 0.2 - height * 0.03,
        foot: markBox.top + (ownStem < STEM_MIN ? markBox.height * MARK_STEM_FOOT : 1),
      },
      film: { top: filmFoot - filmBand, bottom: filmFoot - 10, foot: filmFoot },
    };
  };

  let wholeAt = -1;
  const paintWhole = (now: number): void => {
    if (!wholeSheet) return;
    // Its needle crosses a few pixels a second, so most frames would repaint the same picture.
    const at = Math.round((now / duration) * wholeSheet.width * 2);
    if (at === wholeAt) return;
    wholeAt = at;
    drawWhole(wholeSheet, now, inks);
  };

  const paint = (at: number): void => {
    if (!sheet || !places) return;
    const { needle, stem, rest, film: under } = places;
    const drawn = clamp((at - drawnFrom) / DRAW_MS, 0, 1);
    const front = drawn >= 1 ? Infinity : needle + (sheet.width - needle) * (1 - (1 - drawn) ** 3);
    const top = between(rest.top, under.top, lowered);
    const foot = between(rest.foot, under.foot, lowered);
    drawPassing(
      sheet,
      {
        now: second(at),
        needle,
        span: sheet.width < NARROW ? SPAN_NARROW : SPAN_WIDE,
        top,
        bottom: between(rest.bottom, under.bottom, lowered),
        front,
      },
      inks,
    );
    // The mark's own stem carried up to the lines: it grows from its foot as they are drawn.
    const grown = Math.min(1, (front - needle) / 200);
    sheet.ctx.fillStyle = inks.heard;
    sheet.ctx.fillRect(needle - stem / 2, foot - (foot - top) * grown, stem, (foot - top) * grown);
    if (phase === "playing") paintWhole(shown);
  };

  const tick = (at: number): void => {
    const target = phase === "playing" ? 1 : 0;
    const share = still ? 1 : 1 - Math.exp(-Math.min(at - lastFrame, 100) / SETTLE_MS);
    lastFrame = at;
    lowered = Math.abs(target - lowered) < 0.002 ? target : between(lowered, target, share);
    paint(at);
    const moving = at < drawnFrom + DRAW_MS || lowered !== target || phase === "playing";
    frame = moving ? requestAnimationFrame(tick) : 0;
  };
  const wake = (): void => {
    if (frame) return;
    lastFrame = performance.now();
    frame = requestAnimationFrame(tick);
  };

  // ── The film ────────────────────────────────────────────────────────────────────────────────
  const say = (now: number): void => {
    const at = clamp(now, 0, duration);
    clock.textContent =
      at > 0 || phase === "playing"
        ? `${formatTime(at)} / ${formatTime(duration)}`
        : formatTime(duration);
    whole.setAttribute("aria-valuenow", String(Math.round(at)));
    whole.setAttribute("aria-valuetext", `${formatTime(at)} ${joiner} ${formatTime(duration)}`);
  };

  const enter = (next: Phase): void => {
    phase = next;
    root.dataset.phase = next;
    if (next === "rest") delete root.dataset.waiting;
    label.textContent = next === "rest" ? resting : pause;
    say(film && !film.ended ? film.currentTime : 0);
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
    // The next press starts a finished film over by itself; its lines already stand at the start.
    on("ended", () => {
      shown = 0;
      enter("rest");
    });
    on("timeupdate", () => say(video.ended ? 0 : video.currentTime));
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
      shown = 0;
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
    enter("loading");
    wait(true);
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

  // ── The progress bar ────────────────────────────────────────────────────────────────────────
  // ONE PLACE, ONE SEEK. Each seek empties the decoder and stops the picture until the new place is
  // decoded, so a press asks once and its release adds nothing; a drag asks again only from a new
  // place and only after the last seek has landed, its latest place waiting in `pending`.
  let pending: number | undefined;
  const seek = (to: number): void => {
    if (!film) return;
    pending = undefined;
    film.currentTime = clamp(to, 0, duration - END_MARGIN_S);
    say(film.currentTime);
  };
  const seekPending = (): void => {
    if (pending !== undefined && !film?.seeking) seek(pending);
  };
  let askedX = 0;
  const seekToPointer = (event: PointerEvent): void => {
    askedX = event.clientX;
    const box = whole.getBoundingClientRect();
    pending = ((event.clientX - box.left) / box.width) * duration;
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
      const now = film?.currentTime ?? 0;
      const to: Readonly<Record<string, number>> = {
        ArrowRight: now + STEP_S,
        ArrowUp: now + STEP_S,
        ArrowLeft: now - STEP_S,
        ArrowDown: now - STEP_S,
        PageUp: now + PAGE_S,
        PageDown: now - PAGE_S,
        Home: 0,
        End: duration,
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
  presence.observe(root);

  const settle = (): void => {
    measure();
    wholeAt = -1;
    wake();
  };
  const size = new ResizeObserver(settle);
  size.observe(root);
  size.observe(caption);
  // The name's box is the font's.
  void document.fonts.ready.then(() => {
    if (!signal.aborted) settle();
  });
  settle();

  return () => {
    listeners.abort();
    presence.disconnect();
    size.disconnect();
    cancelAnimationFrame(frame);
    film?.pause();
    if (film && "mediaSession" in navigator) navigator.mediaSession.metadata = null;
  };
}
