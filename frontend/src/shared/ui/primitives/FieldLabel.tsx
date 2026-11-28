/**
 * @file FieldLabel.tsx
 * @description A field's label: sentence case at reading size in graphite, the
 * same recipe as a property's label on the piece card (`.ai/04_design_system.md`
 * § The desk, Type). Every field primitive (`Input`, `Textarea`,
 * `PasswordInput`, `Select`, `SearchSelect`, `DateTimeField`, `TimeField`) and
 * every hand-built field draws its label here, so one form cannot set a field
 * in tracked capitals beside another in sentence case.
 * @module shared/ui/primitives/FieldLabel
 */

import React, { type ReactNode } from "react";

import { Label } from "@/shared/ui/primitives/typography";

export interface FieldLabelProps {
  readonly children: ReactNode;
  /**
   * The control it names, as a `<label>`. Omitted, it is a `<span>` that names
   * a group through its `id` (`aria-labelledby`) or a read-only value under it.
   */
  readonly htmlFor?: string;
  readonly id?: string;
  readonly className?: string;
}

export function FieldLabel({ children, htmlFor, id, className }: FieldLabelProps): React.JSX.Element {
  return (
    <Label
      as={htmlFor ? "label" : "span"}
      htmlFor={htmlFor}
      id={id}
      size="base"
      color="graphite"
      className={className}
    >
      {children}
    </Label>
  );
}
