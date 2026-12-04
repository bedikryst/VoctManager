/**
 * @file FeedbackDock.tsx
 * @description The report sheet's mount, and the error trail it reads from.
 *
 * The way to the sheet stands on the cover at every width, never over the
 * content: on the phone a glyph in the top bar beside the bell, on the desk a
 * glyph beside the bell from 1600 px and a row in the avatar menu below that
 * (`CoverTools`). Every one of them opens the same store, so the sheet is
 * mounted here once, with the shell.
 * @module features/feedback/components/FeedbackDock
 */

import React, { useEffect } from "react";

import { installErrorTrail } from "../lib/errorTrail";
import { FeedbackSheet } from "./FeedbackSheet";

export const FeedbackDock = (): React.JSX.Element => {
  // Mounted once with the shell, so this is where the ambient error listeners
  // belong: they must already be watching when the fault the member reports
  // actually happens.
  useEffect(() => installErrorTrail(), []);

  return <FeedbackSheet />;
};

FeedbackDock.displayName = "FeedbackDock";
