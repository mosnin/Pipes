import { Bot, CheckmarkCircle, CircleDashes, ErrorCircle, Info, Warning } from "@/components/ui/icon";
import type { JiggiconComponent } from "@/components/ui/icon";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/* ==========================================================================
   BANNER, Podium's notice.

   The one place a role wash may tint a full-width block: a 10 to 12% tint on
   a 14px inset with a leading glyph, and no border or side bar (anti-slop
   rule 11). Colour is never the only carrier: the glyph is bound to the role,
   so a greyscale screenshot still says which of the six this is.
   ========================================================================== */

export type BannerRole =
  "positive" | "caution" | "critical" | "agent" | "info" | "neutral";

/**
 * The glyph is bound to the role rather than passed in, so the colour can never
 * be doubled with the wrong shape. Full class strings, because Tailwind reads
 * source text: a template literal would compile to nothing.
 */
const ROLE: Record<
  BannerRole,
  { icon: JiggiconComponent; ground: string; glyph: string }
> = {
  positive: {
    icon: CheckmarkCircle,
    ground: "bg-positive-wash border-positive-border",
    glyph: "text-positive-text",
  },
  caution: {
    icon: Warning,
    ground: "bg-caution-wash border-caution-border",
    glyph: "text-caution-text",
  },
  critical: {
    icon: ErrorCircle,
    ground: "bg-critical-wash border-critical-border",
    glyph: "text-critical-text",
  },
  agent: {
    icon: Bot,
    ground: "bg-agent-wash border-agent-border",
    glyph: "text-agent-text",
  },
  info: {
    icon: Info,
    ground: "bg-info-wash border-info-border",
    glyph: "text-info-text",
  },
  neutral: {
    icon: CircleDashes,
    ground: "bg-neutral-wash border-neutral-border",
    glyph: "text-neutral-text",
  },
};

export interface BannerProps {
  role?: BannerRole;
  title?: ReactNode;
  children?: ReactNode;
  /** A ghost action, right-aligned and top-aligned with the title. */
  action?: ReactNode;
  className?: string;
}

export function Banner({
  role = "neutral",
  title,
  children,
  action,
  className,
}: BannerProps): ReactNode {
  // Zero-data rendering: a banner with nothing to say is not a coloured strip,
  // it is nothing. "Unconfigured service" states must carry a real sentence and
  // a real action (§11.5), never an empty tinted box.
  if (!title && !children) return null;

  const { icon: Glyph, ground, glyph } = ROLE[role];

  return (
    <div
      className={cn(
        // Podium's notice: a 10 to 12% tint on a 14px inset. No border, no side bar.
        "relative flex w-full items-start gap-2.5 rounded-[14px] px-3.5 py-3",
        ground.split(" ")[0],
        className,
      )}
    >
      <Glyph
        size={16}
        strokeWidth={1.75}
        aria-hidden="true"
        className={cn("mt-px shrink-0", glyph)}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {title ? <p className="text-[13px] font-medium text-foreground">{title}</p> : null}
        {children ? (
          <div className="text-[13px] text-muted-foreground">{children}</div>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
