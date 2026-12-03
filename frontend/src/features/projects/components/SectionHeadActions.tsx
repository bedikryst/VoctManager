/**
 * @file SectionHeadActions.tsx
 * @description A project section's acts, written by the page and drawn in
 * the section head the hub's layout owns (`SheetHead`, `.ai/04` § Inside the
 * sheet: a section's act stands in its head). The page renders this where it
 * knows its state; the children are portalled into the head's node, so the
 * head stays the layout's and survives a change of view within the section.
 * On a page with no section head it draws nothing.
 * @module features/projects/components/SectionHeadActions
 */

import React from "react";
import { createPortal } from "react-dom";
import { useOutletContext } from "react-router-dom";

import type { ProjectHubContext } from "../ProjectHubLayout";

export const SectionHeadActions = ({ children }: { readonly children: React.ReactNode }): React.ReactPortal | null => {
  const { headActions } = useOutletContext<ProjectHubContext>();
  return headActions ? createPortal(children, headActions) : null;
};
