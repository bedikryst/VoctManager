/**
 * @file site.mjs
 * @description The portfolio's captures of the live voctensemble.com: stills
 * of the home page, the printed invitation, the About page and one section in
 * three languages side by side, and the donation clip: in a desk window up to
 * the currency, and on a phone through the whole sheet to the thank-you, with
 * no request ever reaching the bank; the press counter's composer, three
 * photographs ticked and saved as one archive; and what bugalski.dev's /sites/
 * shows of the site's design: the home page opening its film, the register
 * ribbons under KONCERTY with the pointer down their index, the phone menu's one
 * ribbon, the landing's footer at noon and at 22:00, and a concert page
 * scrolled. The site is public and holds no member data, so these are taken
 * from production. A visitor who has already chosen silence and seen the
 * preloader, as on a second page, meets no sound gate.
 *
 *   node site.mjs                        # everything
 *   node site.mjs donate donate-mobile   # only the named ones
 *   node site.mjs --lang pl home donate-mobile
 *
 * The site is captured in English unless `--lang pl` or `--lang fr` asks for
 * another version, whose files carry `-pl` or `-fr`: every capture follows the
 * language but the invitation, which is Polish only, the triptych, which holds
 * all three, and the press counter, Polish as the board uses it. Files land in
 * out/site/.
 */

import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Film, filmable } from "./film.mjs";
import { OUT, injectCursor, launch } from "./lib.mjs";

const DIR = join(OUT, "site");
const SITE = process.env.README_MEDIA_SITE ?? "https://voctensemble.com";
const WINDOW = { width: 1440, height: 820 };

/** Where each language's pages start, what its header calls the donation, and its locale. */
const LANGS = {
  en: { prefix: "/en", support: "Support us", locale: "en-GB", suffix: "" },
  pl: { prefix: "", support: "Wesprzyj", locale: "pl-PL", suffix: "-pl" },
  fr: { prefix: "/fr", support: "Nous soutenir", locale: "fr-FR", suffix: "-fr" },
};
const langAt = process.argv.indexOf("--lang");
const LANG = LANGS[langAt === -1 ? "en" : process.argv[langAt + 1]];
if (!LANG) throw new Error(`--lang takes ${Object.keys(LANGS).join(", ")}`);
const HOME = LANG.prefix || "/";
// The vault's amounts read "200 PLN" in every language; a currency word may follow its number.
const AMOUNT = /^\s*200\s*(PLN|zł)\s*$/;

/**
 * A visitor's context past the preloader and the sound gate. The foundation's
 * analytics never count a capture: every page opened here would be a visit, and
 * the thank-you a donation.
 */
async function visitor(browser, { viewport = WINDOW, scale = 2, motion = false, locale = LANG.locale, touch = false, time } = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: scale,
    isMobile: touch,
    hasTouch: touch,
    locale,
    timezoneId: "Europe/Warsaw",
    colorScheme: "dark",
    reducedMotion: motion ? "no-preference" : "reduce",
  });
  await context.route("https://plausible.io/**", (route) => route.abort());
  // A browser clock set to `time`, running from there. Before the script below, which stamps
  // the silence chosen with that clock's now: a stamp from the real clock, hours away, has
  // expired by the page's and brings the sound gate back.
  if (time) await context.clock.install({ time });
  await context.addInitScript(() => {
    localStorage.setItem("voct.demo.audio", JSON.stringify({ choice: "silence", timestamp: Date.now() }));
    sessionStorage.setItem("voct.preloader.seen", "1");
  });
  return context;
}

async function open(page, path) {
  await page.goto(`${SITE}${path}`, { waitUntil: "load", timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(2500);
}

const STILLS = {
  home: HOME,
  invitation: "/zaproszenie",
  about: `${LANG.prefix}/o-nas`,
};

/** Waits in real time, between frames, until `check` (Node side, async) holds. */
async function settle(check, { ms = 30_000, what = "a check" } = {}) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`settle: ${what} still false after ${ms} ms`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** Puts the pointer where a take starts and gives the site's own cursor, which trails it,
    time to arrive before the clock stops. */
async function rest(page, film, x, y) {
  await page.mouse.move(x, y);
  await page.waitForTimeout(1200);
  film.pointer = { x, y };
}

/**
 * Frames of a take while a <video> plays. The page runs on the take's clock, but a video plays
 * on the real one, and a frame here takes far longer than its 1/60 s; so the video is held at
 * rate 0, which leaves it playing, and moved to each frame's moment by hand, and the clip shows
 * the film at its own speed. Each frame waits for the seek to land and for the player to drop
 * its buffering mark.
 */
async function playing(film, video, from, seconds) {
  await video.evaluate((el) => {
    el.playbackRate = 0;
    // A reload of the source resets the rate to this one.
    el.defaultPlaybackRate = 0;
  });
  for (let i = 0; i < Math.round(seconds * film.fps); i += 1) {
    await video.evaluate((el, at) => {
      el.currentTime = at;
    }, from + i / film.fps);
    await settle(() => video.evaluate((el) => !el.seeking && el.readyState >= 2), { what: "the film's seek" });
    await settle(() => video.evaluate((el) => !el.closest(".is-buffering")), { what: "the player's buffering mark" });
    await film.frame();
  }
}

/** Where the home take opens the film: one shot of the men's section, which runs from the
    film's fourth second to its sixteenth. */
const FILM_FROM = 6;

/** The concert page the scrolled take reads: the cycle's debut, whose labels /sites/ also
    shows before and after the board's remark. */
const CONCERT = "/koncerty/wcielenie";

const JOBS = {
  async stills(browser, wanted) {
    const context = await visitor(browser);
    const page = await context.newPage();
    for (const [name, path] of Object.entries(STILLS)) {
      if (wanted.length && !wanted.includes(name)) continue;
      await open(page, path);
      await page.screenshot({ path: join(DIR, `ve-${name}${LANG.suffix}.png`) });
      console.log("still", name);
    }
    await context.close();
  },

  // The home page's opening in Polish, English and French, each at a narrow
  // window, set side by side into one browser-sized picture.
  async triptych(browser) {
    const width = WINDOW.width / 3;
    const parts = [];
    for (const [lang, path] of [["pl", "/"], ["en", "/en"], ["fr", "/fr"]]) {
      const context = await visitor(browser, { viewport: { width, height: WINDOW.height }, locale: lang });
      const page = await context.newPage();
      await open(page, path);
      const file = join(DIR, `triptych-${lang}.png`);
      await page.screenshot({ path: file });
      parts.push(file);
      await context.close();
    }
    execFileSync("ffmpeg", [
      "-y", "-loglevel", "error", ...parts.flatMap((file) => ["-i", file]),
      "-filter_complex", "[0][1][2]hstack=inputs=3", join(DIR, "ve-languages.png"),
    ]);
    console.log("still triptych");
  },

  // Open the donation sheet, pick an amount, switch the currency; no further.
  async donate(browser) {
    const context = await visitor(browser, { motion: true });
    await filmable(context);
    await injectCursor(context);
    const page = await context.newPage();
    const film = new Film(page, join(DIR, "donate-frames"));
    await open(page, HOME);
    await film.begin();
    await film.hold(1.8);
    await film.click(page.getByText(LANG.support, { exact: true }).first());
    // The amounts and currencies are radio buttons, so they are found by tag and text.
    const amount = page.locator("button", { hasText: AMOUNT }).filter({ visible: true }).first();
    await film.see(amount);
    await film.hold(1.8);
    await film.click(amount, { seconds: 0.6 });
    await film.hold(1.2);
    await film.click(page.locator("button", { hasText: /^\s*EUR\s*$/ }).filter({ visible: true }).first(), { seconds: 0.5 });
    await film.hold(3.5);
    await context.close();
    const result = film.encode(join(DIR, `ve-donate${LANG.suffix}.mp4`), { poster: join(DIR, `ve-donate${LANG.suffix}.webp`) });
    console.log("clip donate", result);
  },

  // A whole donation on a phone, by touch: the home page's opening, "Support us"
  // in its header, the sheet over the whole screen, an amount, the currency, the
  // sheet down to its foot and back, an address made up for the take, the
  // consent, the gift, and the thank-you the site opens on the return from the
  // bank. The take answers the donation request itself with that return, so
  // nothing reaches the foundation's server or the bank, and the clip cuts from
  // the pressed button straight to the home page under the thank-you. The window
  // is what a large phone's browser leaves the page with its bars showing, 430 by
  // 740, so the screen stands wider than the app's full-screen 390 by 844.
  async donateMobile(browser) {
    const phone = { width: 430, height: 740 };
    const context = await visitor(browser, { viewport: phone, motion: true, touch: true });
    await filmable(context);
    await context.route("**/api/payments/donations/initiate/", (route) => route.fulfill({
      json: { redirectUrl: `${SITE}${HOME}?donated=success` },
    }));
    const page = await context.newPage();
    const film = new Film(page, join(DIR, "donate-mobile-frames"));
    await open(page, HOME);
    await film.begin();
    await film.hold(1.8);
    await film.tap(page.getByText(LANG.support, { exact: true }).filter({ visible: true }).first());
    const amount = page.locator("button", { hasText: AMOUNT }).filter({ visible: true }).first();
    await film.see(amount);
    await film.hold(1.8);
    await film.tap(amount);
    await film.hold(1.0);
    await film.tap(page.locator("button", { hasText: /^\s*EUR\s*$/ }).filter({ visible: true }).first());
    await film.hold(1.2);

    // The wheel scrolls the sheet under the finger's last place, which lies on it.
    const sheet = page.locator(".vault-sheet");
    const depth = await sheet.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
    if (depth < 200) throw new Error(`donate-mobile: the sheet scrolls only ${depth} px`);
    await film.scroll(depth, 2.6);
    await film.hold(1.2);
    // Back up until the button sits above the window's lower edge, with the
    // address and the consent over it.
    const give = page.locator("button.give-submit");
    const bottom = await give.evaluate((el) => el.getBoundingClientRect().bottom);
    await film.scroll(bottom - (phone.height - 64), 1.8);
    await film.hold(0.5);

    await film.tap(page.locator("#giveEmail"));
    await film.type("anna.nowak@example.com");
    await film.hold(0.5);
    await film.tap(page.locator(".give-consent-box"));
    await film.hold(0.9);

    // The press as tap() draws it, with the release outside a frame: the page
    // leaves for the thank-you the moment the answer arrives.
    const box = await give.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await film.frame(3);
    await page.mouse.down();
    await film.frame(4);
    const back = page.waitForURL(/donated=success/, { waitUntil: "commit" });
    await page.mouse.up();
    await back;
    // The new page's clock stands still before its scripts run, so the
    // thank-you's wait and its fade play in the take.
    await film.begin();
    await page.waitForLoadState("load");
    await page.evaluate(() => document.fonts.ready);
    await film.see(page.locator("#gratitude.is-visible"), { seconds: 6 });
    await film.hold(4.5);
    await context.close();
    const result = film.encode(join(DIR, `ve-donate-mobile${LANG.suffix}.mp4`), { poster: join(DIR, `ve-donate-mobile${LANG.suffix}.webp`) });
    console.log("clip donate-mobile", result);
  },

  // The press counter in a desk window, with the site's own cursor: the head,
  // down to the press photographs, two of the first row and one of the second
  // ticked while the bar at the foot counts them, "Pobierz wybrane", and the
  // archive built in the browser until the bar counts the selection again. The
  // composer reports a saved archive to Plausible, which `visitor` aborts, so
  // the board's download numbers stay clean.
  async press(browser) {
    const context = await visitor(browser, { motion: true, locale: "pl-PL" });
    await filmable(context);
    const page = await context.newPage();
    const film = new Film(page, join(DIR, "press-frames"));
    await open(page, "/press");
    // The page scrolls natively (BaseLayout's `nativeScroll`). A deploy that predates it still
    // mounts Lenis, which eases each wheel step away from where the take sends it.
    await page.evaluate(() => window.__lenis?.destroy());
    // The site's cursor trails the pointer, so it is given time to settle between the head's
    // two columns before the clock stops.
    await page.mouse.move(820, 430);
    await page.waitForTimeout(1200);
    film.pointer = { x: 820, y: 430 };
    await film.begin();
    await film.hold(1.6);

    // A tile's box shows under the pointer, and on every tile once one is ticked. With the
    // group's heading 160 px down, its first row stands whole and the second row's boxes
    // clear the bar that rises at the foot.
    const box = (group, n) => page.locator(`label.press-pick--tile:has(input[data-basket-group="${group}"])`).nth(n);
    const heading = page.locator("#zdjecia h3").first();
    const under = await heading.evaluate((el) => el.getBoundingClientRect().top);
    await film.scroll(under - 160, 1.4);
    await film.hold(0.7);
    await film.click(box("landscape", 0));
    await film.hold(0.8);
    await film.click(box("landscape", 2), { seconds: 0.7 });
    await film.hold(0.6);
    await film.click(box("landscape", 4), { seconds: 0.6 });
    await film.hold(1.0);

    // The archive fetches its files one after another and the bar shows the share that
    // has arrived. A frame here takes real time, so the line is slowed until those bytes
    // take about 1.4 s of clip, measured against the frames just recorded.
    const bytes = await page.evaluate(() => {
      const manifest = JSON.parse(document.getElementById("press-basket-data").textContent);
      const ticked = [...document.querySelectorAll("input[data-basket-item]:checked")];
      return ticked.reduce(
        (sum, input) => sum + manifest.items[input.dataset.basketItem].reduce((n, file) => n + file.bytes, 0),
        manifest.readme.bytes,
      );
    });
    const started = Date.now();
    await film.hold(0.5);
    const perFrame = (Date.now() - started) / 30;
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      uploadThroughput: -1,
      downloadThroughput: Math.round(bytes / ((1.4 * film.fps * perFrame) / 1000)),
    });
    const get = page.locator("[data-basket-get]");
    await film.click(get, { seconds: 0.6 });
    await film.until(() => page.locator("[data-basket-bar]").evaluate((el) => !el.hasAttribute("aria-busy")), { seconds: 20 });
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, uploadThroughput: -1, downloadThroughput: -1 });
    await film.hold(2.4);
    await context.close();
    const result = film.encode(join(DIR, "ve-press.mp4"), { poster: join(DIR, "ve-press.webp") });
    console.log("clip press", result, { bytes, perFrame });
  },

  // The home page's opening in a desk window with the site's own cursor, a click on the
  // film's line under the headline, and the film in its lightbox from FILM_FROM. The clock
  // waits while the film loads, so the lightbox opens on its picture, not on the poster.
  async film(browser) {
    const context = await visitor(browser, { motion: true });
    await filmable(context);
    const page = await context.newPage();
    const film = new Film(page, join(DIR, "film-frames"));
    await open(page, HOME);
    await rest(page, film, 1040, 560);
    await film.begin();
    await film.hold(1.6);
    await film.click(page.locator(".hero [data-video-open]").filter({ visible: true }).first(), { seconds: 0.8 });
    const video = page.locator(".video-lightbox video");
    await settle(async () => (await video.count()) > 0, { what: "the lightbox's film" });
    await playing(film, video, FILM_FROM, 5.5);
    await context.close();
    const result = film.encode(join(DIR, `ve-film${LANG.suffix}.mp4`), { poster: join(DIR, `ve-film${LANG.suffix}.webp`) });
    console.log("clip film", result);
  },

  // The register under KONCERTY in a desk window: the pointer comes to the link, the
  // ribbons slide down through the bar's line, the pointer runs down the index row by row,
  // each silk tugged as its row is under it, and it leaves for where it started, so the set
  // withdraws and the clip's end meets its start.
  async registrum(browser) {
    const context = await visitor(browser, { motion: true });
    await filmable(context);
    const page = await context.newPage();
    const film = new Film(page, join(DIR, "registrum-frames"));
    await open(page, HOME);
    const away = { x: 1040, y: 560 };
    await rest(page, film, away.x, away.y);
    await film.begin();
    await film.hold(1.2);
    await film.glide(page.locator(".registrum > a").filter({ visible: true }).first(), { seconds: 0.8 });
    await film.hold(1.8);
    const rows = page.locator(".registrum-drop .ribbon .ribbon-title");
    const count = await rows.count();
    if (count < 2) throw new Error(`registrum: ${count} rows under KONCERTY`);
    for (let i = 0; i < count; i += 1) {
      await film.glide(rows.nth(i), { seconds: 0.45 });
      await film.hold(0.75);
    }
    await film.glideTo(away.x, away.y, 0.9);
    await film.hold(1.8);
    await context.close();
    const result = film.encode(join(DIR, `ve-registrum${LANG.suffix}.mp4`), { poster: join(DIR, `ve-registrum${LANG.suffix}.webp`) });
    console.log("clip registrum", result);
  },

  // The phone menu on the landing, by touch, in donate-mobile's window: the card opens with
  // its one ribbon unrolling from the head rule to the current page, holds, and closes on
  // "Zamknij", so the clip's end meets its start.
  async menu(browser) {
    const context = await visitor(browser, { viewport: { width: 430, height: 740 }, motion: true, touch: true });
    await filmable(context);
    const page = await context.newPage();
    const film = new Film(page, join(DIR, "menu-frames"));
    await open(page, HOME);
    // On a phone the hero's entrance outlasts open()'s wait, and the clip's end would not
    // meet its start.
    await page.waitForTimeout(3000);
    await film.begin();
    await film.hold(1.2);
    await film.tap(page.locator(".nav-toggle").filter({ visible: true }).first());
    await film.hold(3.6);
    await film.tap(page.locator(".nave-close").filter({ visible: true }).first());
    await film.hold(1.4);
    await context.close();
    const result = film.encode(join(DIR, `ve-menu${LANG.suffix}.mp4`), { poster: join(DIR, `ve-menu${LANG.suffix}.webp`) });
    console.log("clip menu", result);
  },

  // The landing's foot in a desk window at noon and at 21:00 in Warsaw. The night plate is the
  // landing's alone and follows the hour (horaeCanonicae.ts: only Completorium and Matutinum
  // take it), so the browser's clock is set, never a class. The footer's island keeps the
  // text of the build it was rendered in until its own state changes: the clock starts 20 s
  // before an hour that turns the office, the island hydrates as the foot comes into view, and
  // the still is taken once the tick at that hour has printed the time and the new hour's
  // name. At 22:00 the name would stay the build's, since Completorium holds on both sides.
  async footer(browser) {
    for (const [name, at, hora] of [["noon", "12:00", "Sexta"], ["night", "21:00", "Completorium"]]) {
      const hour = new Date(`2026-12-12T${at}:00+01:00`);
      const context = await visitor(browser, { time: new Date(hour.getTime() - 20_000) });
      const page = await context.newPage();
      await open(page, HOME);
      await page.evaluate(() => window.__lenis?.destroy());
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await settle(() => page.evaluate(([hm, office]) => document.querySelector(".dateline-clock")?.textContent.startsWith(hm)
        && document.querySelector(".dateline-hora")?.textContent.trim() === office, [at, hora]), {
        ms: 60_000,
        what: `the footer's ${hora} at ${at}`,
      });
      // The plate turns at the hour over the footer's 1.6 s transition.
      await page.waitForTimeout(2500);
      const lumen = await page.evaluate(() => document.body.dataset.lumen);
      if (lumen !== (name === "night" ? "nox" : "dies")) throw new Error(`footer: ${at} reads ${lumen}`);
      await page.screenshot({ path: join(DIR, `ve-footer-${name}${LANG.suffix}.png`) });
      await context.close();
      console.log("still footer", name);
    }
  },

  // A concert page in a desk window, scrolled from its head down through its programme a
  // screen at a time, each stop held long enough to see what stands there. The site's cursor
  // waits at the right margin, clear of the text column.
  async concert(browser) {
    const context = await visitor(browser, { motion: true });
    await filmable(context);
    const page = await context.newPage();
    const film = new Film(page, join(DIR, "concert-frames"));
    await open(page, `${LANG.prefix}${CONCERT}`);
    // As in `press`: a deploy that predates native scrolling still mounts Lenis.
    await page.evaluate(() => window.__lenis?.destroy());
    await rest(page, film, 1390, 520);
    await film.begin();
    await film.hold(1.4);
    for (let i = 0; i < 6; i += 1) {
      await film.scroll(WINDOW.height - 80, 1.3);
      await film.hold(0.9);
    }
    await context.close();
    const result = film.encode(join(DIR, `ve-concert${LANG.suffix}.mp4`), { poster: join(DIR, `ve-concert${LANG.suffix}.webp`) });
    console.log("clip concert", result);
  },
};

const wanted = process.argv.slice(2).filter((_, index) => langAt === -1 || (index !== langAt - 2 && index !== langAt - 1));
mkdirSync(DIR, { recursive: true });
const browser = await launch({ args: ["--disable-smooth-scrolling"] });
try {
  const stills = wanted.filter((name) => name in STILLS);
  if (!wanted.length || stills.length) await JOBS.stills(browser, stills);
  if (!wanted.length || wanted.includes("triptych")) await JOBS.triptych(browser);
  if (!wanted.length || wanted.includes("donate")) await JOBS.donate(browser);
  if (!wanted.length || wanted.includes("donate-mobile")) await JOBS.donateMobile(browser);
  if (!wanted.length || wanted.includes("press")) await JOBS.press(browser);
  for (const name of ["film", "registrum", "menu", "footer", "concert"]) {
    if (!wanted.length || wanted.includes(name)) await JOBS[name](browser);
  }
} finally {
  await browser.close();
}
