/**
 * @file links.ts
 * @description Where a finance surface sends the reader to work on a cost:
 * its own row in the project's hub budget — Honoraria for a fee, Wydatki for
 * an expense — focused by `?focus=`, which scrolls to and marks the row.
 * @module features/finance/lib/links
 */

import { projectHubPath } from "@/features/projects/lib/projectHubRoutes";

import type { PayableKind } from "../types/finance.dto";

export interface CostItemRef {
  readonly project_id: string;
  readonly kind: PayableKind;
  readonly cost_item_id: string;
}

export const costItemHref = ({ project_id, kind, cost_item_id }: CostItemRef): string =>
  `${projectHubPath(project_id, kind === "EXPENSE" ? "budget-costs" : "budget-people")}?focus=${cost_item_id}`;
