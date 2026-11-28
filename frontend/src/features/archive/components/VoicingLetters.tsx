/**
 * @file VoicingLetters.tsx
 * @description A voicing as the letters musicians write, in ink: IBM Plex Sans
 * at 13 px, tracked 0.14 em. Divisi is a repeated letter (SSATB); a second choir
 * is a second group 9 px away ("SSATB SATB"). A musician reads the shape (SB,
 * SSATB, two groups) before the letters, which is why this one intrinsic fact
 * is a form and not byline type. It spends no section colour: most pieces are
 * SATB, and colour on the resting case would mark nothing.
 *
 * The tracking is taken off the last letter, so the group ends on its column's
 * edge instead of a tracking's width short of it.
 * @module features/archive/components/VoicingLetters
 */

import React from "react";

import { Text } from "@/shared/ui/primitives/typography";

interface VoicingLettersProps {
  /** The voicing as stored ("SATB", "SSATB SATB"). */
  readonly voicing: string;
}

export const VoicingLetters = ({ voicing }: VoicingLettersProps): React.JSX.Element => {
  const groups = voicing.trim().split(/\s+/);
  return (
    <Text
      as="span"
      weight="medium"
      color="default"
      className="inline-flex gap-2.25 text-[13px] leading-none tracking-[0.14em]"
    >
      {groups.map((group, index) => (
        <span key={index} className="last:-mr-[0.14em]">
          {group}
        </span>
      ))}
    </Text>
  );
};
