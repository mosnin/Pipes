import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Fabric1 weave mark. */
export function Mark({
  className,
  size = 18,
}: {
  className?: string;
  size?: number;
}): ReactNode {
  return (
    <svg
      viewBox="0 0 224 224"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path d="M12 45 43 14H212L178 48H65V100L31 134V45ZM31 163 81 113H170L137 146H96L31 211ZM83 67H167L133 100H83Z" />
    </svg>
  );
}

/** The wordmark uses the dedicated, regular-weight brand type role. */
export function Wordmark({ className }: { className?: string }): ReactNode {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-2 text-ink",
        className,
      )}
    >
      <Mark size={24} />
      <span className="t-brand whitespace-nowrap">Fabric1</span>
    </span>
  );
}
