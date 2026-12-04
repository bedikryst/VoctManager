/**
 * @file BudgetHeadMenu.tsx
 * @description The `⋯` in Budżet's section head: the open view's own rarer
 * acts (its `children`), then `Projekt w Finansach`, the way to this project's
 * row among every project's money in Biuro. Each view mounts it, so the menu
 * holds what that view offers. Budżet's one gold is `Zatwierdź kosztorys` for
 * the board while a plan waits (`BudgetStandingSection`), set before this.
 * @module features/finance/budget/BudgetHeadMenu
 */

import React from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Landmark, MoreHorizontal } from "lucide-react";

import { SectionHeadActions } from "@/features/projects/components/SectionHeadActions";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { Button } from "@/shared/ui/primitives/Button";

interface BudgetHeadMenuProps {
  readonly projectId: string;
  /** The view's own items, above the way to Finanse. */
  readonly children?: React.ReactNode;
}

/** Finanse → Projekty with this project's row marked. */
export const financeProjectPath = (projectId: string): string =>
  `/panel/finance/projects?projekt=${encodeURIComponent(projectId)}`;

export function BudgetHeadMenu({ projectId, children }: BudgetHeadMenuProps): React.JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const hasOwn = React.Children.toArray(children).length > 0;

  return (
    <SectionHeadActions>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="icon" size="icon" aria-label={t("finance.head.more", "Więcej o budżecie")}>
            <MoreHorizontal size={16} aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          {children}
          {hasOwn && <DropdownMenuSeparator />}
          <DropdownMenuItem
            icon={<Landmark size={16} />}
            description={t("finance.head.in_finance_hint", "Pieniądze wszystkich projektów w Biurze")}
            onSelect={() => navigate(financeProjectPath(projectId))}
          >
            {t("finance.head.in_finance", "Projekt w Finansach")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SectionHeadActions>
  );
}
