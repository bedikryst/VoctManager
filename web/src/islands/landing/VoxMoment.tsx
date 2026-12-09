/**
 * @file VoxMoment.tsx
 * @description The film in movement II begins after tacet. VideoPlayer owns cross-surface
 *  resume and ambient audio ducking. The page supplies the optimized poster and localized copy.
 *
 *  The server render and hydration use the same locale and copy from props so the film's
 *  rubric retains the DOM node observed by the landing reveal controller.
 * @module islands/landing/VoxMoment
 */

import { VOX_VIDEO } from "../../data/landing/video";
import type { Locale } from "../../i18n/config";
import { VideoPlayer } from "./video/VideoPlayer";
import { Typo } from "./lib/Typo";

interface VoxMomentProps {
  /** Optimized poster URL, computed by LandingPage.astro via getImage. */
  readonly poster: string;
  /** The vernacular half of the `Vox ·` rubric, which also names the section. */
  readonly eyebrow: string;
  /** The film's caption, under the frame. */
  readonly caption: string;
  readonly lang: Locale;
}

export function VoxMoment({
  poster,
  eyebrow,
  caption,
  lang,
}: VoxMomentProps): React.JSX.Element {
  return (
    <Typo locale={lang}>
      <section className="vox" aria-label={eyebrow}>
        <div className="vox-inner">
          {/* The rubric uses the landing's ink reveal. The player manages its own entrance. */}
          <p className="vox-eyebrow reveal">
            <span className="lat">Vox</span> · {eyebrow}
          </p>
          <VideoPlayer
            src={VOX_VIDEO.src}
            srcAv1={VOX_VIDEO.srcAv1}
            duration={VOX_VIDEO.duration}
            poster={poster}
            caption={caption}
            lang={lang}
          />
        </div>
      </section>
    </Typo>
  );
}
