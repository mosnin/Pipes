"use client";

import type { ReactNode } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { getTerm } from "@/domain/dynamics/vocabulary";
import { cn } from "@/lib/utils";

/**
 * A system dynamics word with its glossary definition one hover or focus away.
 * The definition comes from the one vocabulary (src/domain/dynamics/vocabulary.ts),
 * so the editor, the API and docs/systems_glossary.md never disagree.
 */
export function Term({ id, children, className }: { id: string; children?: ReactNode; className?: string }): ReactNode {
  const term = getTerm(id);
  if (!term) return <>{children}</>;
  return (
    <Tooltip
      content={
        <span>
          <span className="font-semibold">{term.name}.</span> {term.definition}
        </span>
      }
    >
      {/* Focusable so the definition opens from the keyboard too; it does nothing when pressed. */}
      <span tabIndex={0} className={cn("cursor-help rounded-sm underline decoration-ink-4 decoration-dotted underline-offset-3 focus-visible:outline-2 focus-visible:outline-focus", className)}>
        {children ?? term.name}
      </span>
    </Tooltip>
  );
}
