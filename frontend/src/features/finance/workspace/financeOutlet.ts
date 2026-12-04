/**
 * @file financeOutlet.ts
 * @description What the finance workspace (`FinanceWorkspace`) hands every
 * section: the foundation's overview, already loaded and gated, and the node
 * of the section head's acts. The workspace owns the one request; a section
 * reads this instead of asking again, and puts its act in the head through
 * `FinanceHeadActions` rather than drawing a head of its own.
 * @module features/finance/workspace/financeOutlet
 */

import type React from "react";
import { createPortal } from "react-dom";
import { useOutletContext } from "react-router-dom";

import type { FinanceOverviewDTO } from "../types/finance.dto";

export interface FinanceOutletContext {
  readonly overview: FinanceOverviewDTO;
  /** The section head's node for the page's acts; null until the head mounts. */
  readonly headActions: HTMLElement | null;
}

export const useFinanceOutlet = (): FinanceOutletContext =>
  useOutletContext<FinanceOutletContext>();

/** A finance section's act, standing in the head at the title's right. */
export const FinanceHeadActions = ({ children }: { readonly children: React.ReactNode }): React.ReactPortal | null => {
  const { headActions } = useFinanceOutlet();
  return headActions ? createPortal(children, headActions) : null;
};
