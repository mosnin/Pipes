"use client";

/**
 * The arrow at the end of a link row. It moves when its link is hovered or
 * focused, through the icon's own motion. `group/arrow` on the link is no
 * longer needed but does no harm.
 */
import { ArrowRight } from "@/components/ui/icon";
import { cn as cx } from "@/lib/utils";

export function MorphArrow({ className }: { className?: string }) {
  return <ArrowRight aria-hidden className={cx("size-3.5 shrink-0", className)} />;
}
