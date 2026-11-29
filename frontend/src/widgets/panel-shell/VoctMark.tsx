/**
 * @file VoctMark.tsx
 * @description The family's V (`web/public/voct-mark.svg`) set as a letter, in
 * `currentColor` so it takes the ink of either theme. Decorative; the caller
 * names the word.
 *
 * Bare, it is the V alone, cropped to its letter box (top serifs to vertex).
 * With `stem` it is the whole mark as the ensemble signs with it: the axis
 * running through the V and on below the baseline, and the note under the
 * axis's end. Both are corrected for text sizes, where the drawing's own
 * proportions would vanish: the axis is a one-pixel line at any size, and the
 * note is drawn at twice its size, its gap to the axis kept.
 * @module widgets/panel-shell/VoctMark
 */

import React from "react";

const VOCT_MARK_PATH =
  "M 0,660.1 L 231,660.1 C 229.4,660.6 224.5,661.1 221.4,661.6 C 218.2,662.1 215.7,662.6 212.3,663.5 C 208.9,664.3 204.8,665.3 200.8,666.5 C 196.9,667.7 193.2,668.8 188.8,670.7 C 184.4,672.6 179.1,674.9 174.6,677.9 C 170.1,680.9 165.2,685 161.8,688.8 C 158.5,692.6 156.1,696.4 154.4,700.8 C 152.7,705.3 151.5,709.7 151.7,715.3 C 151.8,721 152.1,725.4 155.3,734.6 C 158.5,743.9 164.7,756.7 170.9,770.8 C 177.1,784.9 189.1,811 192.7,819.1 L 500,1475.7 L 500,1549 L 517.1,1512.2 C 587.6,1369.7 657.2,1227 724.8,1084.4 C 762.9,1004 801.1,923.6 836.3,843.2 C 838,839.2 841.7,831.1 846.8,819.1 C 851.9,807 861.4,784.9 866.9,770.8 C 872.4,756.7 877.1,743.9 879.7,734.6 C 882.3,725.4 882.6,721 882.4,715.3 C 882.2,709.7 880.6,705.3 878.6,700.8 C 876.5,696.4 873.8,692.6 869.9,688.8 C 866,685 860.5,680.9 855.3,677.9 C 850,674.9 843.6,672.6 838.4,670.7 C 833.1,668.8 829,667.7 823.9,666.5 C 818.8,665.3 812.7,664.3 807.6,663.5 C 802.5,662.6 799.6,662.1 793.1,661.6 C 786.7,661.1 773,660.6 769,660.4 L 1000,660.1 C 998.9,660.6 995.7,661.1 993.4,661.6 C 991.1,662.1 989,662.6 986.1,663.5 C 983.3,664.3 979.6,665.3 976.2,666.5 C 972.8,667.7 969.7,668.8 965.6,670.7 C 961.5,672.6 956.6,674.9 951.8,677.9 C 946.9,680.9 941.1,685 936.4,688.8 C 931.7,692.6 927.6,696.4 923.6,700.8 C 919.6,705.3 915.7,709.7 912.1,715.3 C 908.5,721 906.5,725.4 902,734.6 C 897.4,743.9 891.5,756.7 884.8,770.8 C 878.1,784.9 867.8,807 862.1,819.1 C 856.4,831.1 852.6,839.2 850.7,843.2 L 500,1584.7 C 147.4,839.2 143.5,831.1 137.8,819.1 C 132.1,807 121.7,784.9 115,770.8 C 108.3,756.7 102.5,743.9 97.9,734.6 C 93.4,725.4 91.4,721 87.8,715.3 C 84.2,709.7 80.3,705.3 76.3,700.8 C 72.3,696.4 68.2,692.6 63.5,688.8 C 58.8,685 52.9,680.9 48,677.9 C 43.2,674.9 38.5,672.6 34.4,670.7 C 30.3,668.8 26.9,667.7 23.5,666.5 C 20.1,665.3 16.7,664.3 13.9,663.5 C 11.1,662.6 8.9,662.1 6.6,661.6 C 4.3,661.1 1.1,660.6 0,660.4 Z";

/** The V's letter box in the drawing's units: top serifs to vertex. */
const LETTER_BOX = "0 660.1 1000 924.6";

/**
 * The whole mark: the drawing's axis starts at 0 and ends at 2221.7; the note,
 * doubled, keeps the drawing's gap of about 160 units under it.
 */
const STEM_BOX = "0 0 1000 2540";
const AXIS_END_Y = 2221.7;
const NOTE = { cx: 500, cy: 2460, rx: 121.6, ry: 77 } as const;

/** Height of the whole mark over the V's own height, and how far it hangs below the V. */
export const VOCT_STEM_HEIGHT_RATIO = 2540 / 924.6;
export const VOCT_STEM_DESCENT_RATIO = (2540 - 1584.7) / 924.6;

interface VoctMarkProps {
  readonly className?: string;
  readonly style?: React.CSSProperties;
  /** Draw the axis and the note with the V. */
  readonly stem?: boolean;
}

export const VoctMark = ({ className, style, stem = false }: VoctMarkProps): React.JSX.Element => (
  <svg
    viewBox={stem ? STEM_BOX : LETTER_BOX}
    fill="currentColor"
    aria-hidden="true"
    focusable="false"
    overflow="visible"
    className={className}
    style={style}
  >
    {stem && (
      <>
        <line
          x1={500}
          y1={0}
          x2={500}
          y2={AXIS_END_Y}
          stroke="currentColor"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
        <ellipse
          cx={NOTE.cx}
          cy={NOTE.cy}
          rx={NOTE.rx}
          ry={NOTE.ry}
          transform={`rotate(-22.7 ${NOTE.cx} ${NOTE.cy})`}
        />
      </>
    )}
    {/* The thin arm is about 11 units wide: a third of a pixel at text sizes,
        which a screen draws as nothing. The half-pixel outline gives both arms
        the same addition, so the V keeps its contrast and keeps both arms. */}
    <path
      d={VOCT_MARK_PATH}
      stroke="currentColor"
      strokeWidth={0.5}
      strokeLinejoin="round"
      vectorEffect="non-scaling-stroke"
    />
  </svg>
);
