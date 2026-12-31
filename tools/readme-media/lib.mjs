/**
 * @file lib.mjs
 * @description Shared plumbing for the README media takes: staging the dev
 * database, logging in once, opening themed browser contexts on system Edge,
 * a visible cursor for recorded takes, the public site's comment mode, and the
 * ffmpeg GIF conversion.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const OUT = join(HERE, "out");
export const BASE = process.env.README_MEDIA_BASE ?? "http://localhost";
// Where the API answers: behind the same nginx as the docker panel, on the
// published :8000 when the panel comes from the Vite dev server.
const API = process.env.README_MEDIA_API ?? (BASE.includes(":5173") ? "http://localhost:8000" : BASE);
const CONTAINER = "voctmanager-web-1";

// Mozart, Ave verum corpus, arr. Reinecke. Engraved by the Mutopia Project,
// CC BY 4.0; the README credits it wherever the stand is shown.
const SCORE_URL = "https://www.mutopiaproject.org/ftp/MozartWA/AveverumM/AveverumM-a4.pdf";

export const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  phone: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
  // An iPad upright on a music stand: one page, top to bottom.
  tablet: {
    viewport: { width: 820, height: 1180 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
};

/**
 * The command line shared by shots.mjs and gifs.mjs: `--lang <code>` and the
 * take names around it. `say(pl, en)` picks a text wait in that language, and
 * `suffix` tags the output files of every language but Polish.
 */
export function cliArgs(argv = process.argv.slice(2)) {
  const at = argv.indexOf("--lang");
  const lang = at === -1 ? "pl" : argv[at + 1];
  const names = at === -1 ? argv : argv.filter((_, index) => index !== at && index !== at + 1);
  return {
    lang,
    names,
    say: (pl, en) => (lang === "en" ? en : pl),
    suffix: lang === "pl" ? "" : `-${lang}`,
  };
}

/**
 * Stage the seeded database and return the ids the takes navigate to. `lang`
 * is the interface language the signed-in accounts get (see prepare.py).
 */
export async function stage({ lang = "pl" } = {}) {
  mkdirSync(join(OUT, "scores"), { recursive: true });
  const score = join(OUT, "scores", "ave-verum-mozart.pdf");
  if (!existsSync(score)) {
    const response = await fetch(SCORE_URL);
    if (!response.ok) throw new Error(`score download failed: ${response.status}`);
    writeFileSync(score, Buffer.from(await response.arrayBuffer()));
  }
  execFileSync("docker", ["cp", score, `${CONTAINER}:/tmp/readme-media-score.pdf`]);
  // The seed's practice tracks are one-second placeholders, which the player
  // reads out as "0:01". Silence as long as the piece stands in for them.
  const silence = join(OUT, "scores", "silence-3m05.mp3");
  if (!existsSync(silence)) {
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=22050:cl=mono",
      "-t", "185", "-b:a", "16k", silence]);
  }
  execFileSync("docker", ["cp", silence, `${CONTAINER}:/tmp/readme-media-silence.mp3`]);
  const output = execFileSync(
    "docker",
    ["exec", "-i", "-e", `READMEMEDIA_LANG=${lang}`, CONTAINER, "python", "manage.py", "shell"],
    { input: readFileSync(join(HERE, "prepare.py")) },
  ).toString();
  const line = output.split("\n").find((row) => row.startsWith("READMEMEDIA "));
  if (!line) throw new Error(`prepare.py printed no ids:\n${output}`);
  return JSON.parse(line.slice("READMEMEDIA ".length));
}

/** Run Python in the web container's Django shell and return what it printed. */
export function django(code) {
  return execFileSync("docker", ["exec", "-i", CONTAINER, "python", "manage.py", "shell"], { input: code }).toString();
}

/**
 * The dev stack holds an API key, so a report a take files would be answered
 * by the paid support agent two minutes later. A finished run recorded at once
 * marks the report as read, and the queued run then stands down as covered.
 */
export function settleReports() {
  django(`
from django.utils import timezone
from core.models import FeedbackReport
from support.models import SupportRun, SupportRunResult, SupportRunTrigger
for report in FeedbackReport.objects.filter(support_runs__isnull=True):
    SupportRun.objects.create(report=report, trigger=SupportRunTrigger.AUTO, result=SupportRunResult.SILENT, finished_at=timezone.now())
`);
}

export async function launch({ args = [] } = {}) {
  return chromium.launch({ channel: "msedge", headless: true, args });
}

/**
 * Log in and hand back the cookie jar every themed context reuses. Sessions
 * are kept in out/sessions/ and reused while the API still accepts them: a
 * login spends about five anonymous requests against DRF's 10/minute budget,
 * so two runs in a row would otherwise be refused with 429.
 */
export async function login(browser, email, password) {
  const saved = join(OUT, "sessions", `${email}.json`);
  if (existsSync(saved)) {
    const state = JSON.parse(readFileSync(saved, "utf8"));
    const probe = await browser.newContext({ storageState: state });
    const me = await probe.request.get(`${API}/api/users/me/`);
    const body = me.ok() ? await me.json().catch(() => ({})) : {};
    const valid = body.email?.toLowerCase() === email.toLowerCase();
    await probe.close();
    if (valid) return state;
  }
  const state = await freshLogin(browser, email, password);
  mkdirSync(dirname(saved), { recursive: true });
  writeFileSync(saved, JSON.stringify(state));
  return state;
}

async function freshLogin(browser, email, password) {
  const context = await browser.newContext(VIEWPORTS.desktop);
  const page = await context.newPage();
  await page.goto(`${BASE}/login`);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.endsWith("/login"), { timeout: 30_000 }),
    page.locator('button[type="submit"]').click(),
  ]);
  const state = await context.storageState();
  await context.close();
  return state;
}

/** The localStorage the panel reads on boot: theme, language, no install prompt. */
function panelStorage(theme, lang, extra) {
  return {
    "voct.theme": theme,
    voctmanager_lang: lang,
    "voct.pwa.install.dismissed-at": String(Date.now()),
    "voct:last-workspace": "panel",
    ...extra,
  };
}

/** A context for one theme at one size, sharing the logged-in cookie jar. */
export async function themedContext(browser, {
  state, size, theme, lang = "pl", storage = {}, viewport, motion = false, scale, ids,
}) {
  const context = await browser.newContext({
    ...VIEWPORTS[size],
    ...(scale ? { deviceScaleFactor: scale } : {}),
    viewport: viewport ?? VIEWPORTS[size].viewport,
    storageState: state,
    colorScheme: theme,
    locale: lang === "en" ? "en-GB" : "pl-PL",
    timezoneId: "Europe/Warsaw",
    serviceWorkers: "block",
    reducedMotion: motion ? "no-preference" : "reduce",
  });
  await context.addInitScript((entries) => {
    try {
      for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
    } catch {
      // Storage can be unavailable on about:blank; the app's own origin gets it.
    }
  }, panelStorage(theme, lang, storage));
  if (ids?.admin_avatar_dir) {
    await context.route(`**/media/${ids.admin_avatar_dir}/**`, (route) => route.fulfill({
      contentType: "image/svg+xml",
      body: initialsAvatar(ids.admin_initials),
    }));
  }
  return context;
}

/** An avatar in the seed's manner: initials on a gold-to-sage gradient. */
function initialsAvatar(initials) {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">'
    + '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
    + '<stop offset="0" stop-color="#c2a878"/><stop offset="1" stop-color="#8f9d80"/></linearGradient></defs>'
    + '<rect width="256" height="256" fill="url(#g)"/>'
    + '<text x="128" y="128" dy=".35em" text-anchor="middle" font-family="Georgia, serif" font-size="100" '
    + `fill="#fffaf0">${initials}</text></svg>`;
}

/** Wait for data to land and motion to settle before a still. */
export async function settle(page, extra = 600) {
  await page.waitForLoadState("networkidle").catch(() => {});
  // Every EtherealLoader carries aria-busy while its data is in flight.
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 20_000 })
    .catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(extra);
}

/**
 * Scroll whatever holds the element so it sits `offset` px below the top of
 * that scroller's visible box, before filming. The panel's pages scroll inside
 * the shell's sheet, so the window does not move there; the public site and
 * the Django admin scroll the document, which is the fallback.
 */
export async function bringTo(locator, offset) {
  await locator.evaluate((node, top) => {
    let box = node.parentElement;
    while (box && box !== document.body) {
      const { overflowY } = getComputedStyle(box);
      if (/(auto|scroll|overlay)/.test(overflowY) && box.scrollHeight > box.clientHeight) break;
      box = box.parentElement;
    }
    const scroller = box && box !== document.body ? box : document.scrollingElement;
    const edge = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
    scroller.scrollTop += node.getBoundingClientRect().top - edge - top;
  }, offset);
}

/**
 * Headless Edge draws no pointer, so recorded takes get one: a dot that
 * follows mouse events and pulses on press.
 */
export async function injectCursor(context) {
  await context.addInitScript(() => {
    const mount = () => {
      if (document.getElementById("readme-media-cursor")) return;
      const dot = document.createElement("div");
      dot.id = "readme-media-cursor";
      Object.assign(dot.style, {
        position: "fixed",
        left: "0",
        top: "0",
        width: "22px",
        height: "22px",
        marginLeft: "-11px",
        marginTop: "-11px",
        borderRadius: "50%",
        background: "rgba(20, 20, 20, 0.35)",
        border: "2px solid rgba(255, 255, 255, 0.9)",
        boxShadow: "0 1px 4px rgba(0, 0, 0, 0.35)",
        pointerEvents: "none",
        zIndex: "2147483647",
        transition: "transform 120ms ease-out",
        transform: "translate(-100px, -100px)",
      });
      document.documentElement.appendChild(dot);
      let x = -100;
      let y = -100;
      let scale = 1;
      const paint = () => {
        dot.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
      };
      const follow = (event) => {
        x = event.clientX;
        y = event.clientY;
        paint();
      };
      window.addEventListener("pointermove", follow, true);
      window.addEventListener("pointerdown", (event) => {
        follow(event);
        scale = 0.7;
        paint();
      }, true);
      window.addEventListener("pointerup", () => {
        scale = 1;
        paint();
      }, true);
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", mount);
    } else {
      mount();
    }
  });
}

/**
 * Open the public site as a visitor's second page: silence chosen and the
 * preloader seen, since in comment mode a click on the sound gate would open
 * its text instead. On the Astro dev server the toolbar sits in the frame and
 * has a "Menu" of its own; its shadow root's styles outrank the page's, so it
 * is taken out of the page. Call before `goto`.
 */
export async function enterSite(page) {
  await page.addInitScript(() => {
    localStorage.setItem("voct.demo.audio", JSON.stringify({ choice: "silence", timestamp: Date.now() }));
    sessionStorage.setItem("voct.preloader.seen", "1");
    new MutationObserver(() => {
      for (const toolbar of document.querySelectorAll("astro-dev-toolbar")) toolbar.remove();
    }).observe(document, { childList: true, subtree: true });
  });
}

/**
 * The text box of comment mode's sheet. A plain field opens in a textarea, a
 * field with markup in a contenteditable; the sheet's first such box is the
 * text, the note's comes after.
 */
export function commentEditor(page) {
  return page.locator('textarea, [contenteditable="true"]').filter({ visible: true }).first();
}

/** Select words inside that box, so typing replaces them and nothing else. */
export async function selectWords(editor, words) {
  await editor.evaluate((root, needle) => {
    root.focus();
    if (root instanceof HTMLTextAreaElement) {
      const at = root.value.indexOf(needle);
      if (at === -1) throw new Error(`"${needle}" is not in the editor`);
      root.setSelectionRange(at, at + needle.length);
      return;
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.data.indexOf(needle);
      if (at === -1) continue;
      window.getSelection().setBaseAndExtent(node, at, node, at + needle.length);
      return;
    }
    throw new Error(`"${needle}" is not in the editor`);
  }, words);
}

/**
 * Cut a clip into a README GIF: the chosen segments of the take, each played at
 * its own speed, 12 fps, one palette per take so the gradients do not band.
 * Segments are [startSeconds, endSeconds, speed]; `crop` is [x, y, width,
 * height] as fractions of the frame, and `width` the GIF's own.
 */
export function toGif(clip, gif, { segments, crop = [0, 0, 1, 1], width = 960, fps = 12 }) {
  const [x, y, w, h] = crop;
  const parts = segments.map(([start, end, speed = 1], index) =>
    `[0:v]trim=start=${start}:end=${end},setpts=(PTS-STARTPTS)/${speed}[s${index}]`);
  const joined = segments.map((_, index) => `[s${index}]`).join("");
  const graph = `${parts.join(";")};${joined}concat=n=${segments.length}:v=1:a=0,`
    + `fps=${fps},crop=iw*${w}:ih*${h}:iw*${x}:ih*${y},scale=${width}:-1:flags=lanczos,split[a][b];`
    + "[a]palettegen=stats_mode=diff[p];"
    + "[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle";
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", clip, "-filter_complex", graph, "-loop", "0", gif]);
}
