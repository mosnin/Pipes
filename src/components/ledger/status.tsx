import type { JiggiconComponent } from "@/components/ui/icon";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The six roles are the entire semantic colour vocabulary of the product
 * (§4.3). Each one answers "this hue means ___" with a noun from the domain:
 *
 *   positive   head revision · merged · succeeded · accepted · healthy band
 *   caution    uncommitted · open branch · draft · expiring · stale
 *   critical   failed · revoked · conflict · breached · destructive
 *   agent      machine origin, and nothing else
 *   info       in review · the second chart series (teal, deliberately not blue)
 *   neutral    archived · closed · not started · no data
 */
export type SignalRole =
  "positive" | "caution" | "critical" | "agent" | "info" | "neutral";

export interface StatusPillProps {
  role: SignalRole;
  children: ReactNode;
  /** A leading glyph when the state has its own. */
  icon?: JiggiconComponent;
  className?: string;
}

/**
 * LEDGER INSTRUMENT — StatusPill (§9.6).
 *
 * The wash carries the hue and the label carries the meaning. Never interactive: if a state needs a menu, the chevron goes
 * in an icon button BESIDE the pill, so a read-only indicator can never be
 * mistaken for a control.
 */
export function StatusPill({
  role,
  children,
  icon: Icon,
  className,
}: StatusPillProps): ReactNode {
  return (
    <span
      className={cn(
        // Measured on the reference's "Active": 52 x 20 with an 8px radius.
        // 0 8px 0 6px — the leading mark is optically tighter than the
        // trailing edge of a label.
        // Podium's Badge: a 20px pill with a 10 to 12% tint.
        "inline-flex h-5 max-w-[160px] shrink-0 items-center gap-1 rounded-full px-2",
        WASH[role],
        className,
      )}
    >
      {Icon ? (
        <Icon
          aria-hidden="true"
          size={12}
          strokeWidth={1.5}
          className={cn("shrink-0", MARK_TEXT[role])}
        />
      ) : null}
      {/* Sentence case, not caps. The reference labels a state the way it
          would be spoken — "Active", "Fulfilled" — and an all-caps chip in a
          13px table reads as a second heading level competing with the row. */}
      <span className={cn("truncate text-[11px] font-medium", INK[role])}>
        {children}
      </span>
    </span>
  );
}

/* Static maps, never interpolated class names — Tailwind only ships what it can
   see in the source. */

const MARK_TEXT: Record<SignalRole, string> = {
  positive: "text-positive",
  caution: "text-caution",
  critical: "text-critical",
  agent: "text-agent",
  info: "text-info",
  neutral: "text-neutral",
};

const WASH: Record<SignalRole, string> = {
  positive: "bg-positive-wash",
  caution: "bg-caution-wash",
  critical: "bg-critical-wash",
  agent: "bg-agent-wash",
  info: "bg-info-wash",
  neutral: "bg-neutral-wash",
};

/**
 * Neutral has no `-text` of its own, so it borrows the ink ramp (§4.3). It
 * borrows rung TWO, not rung three. Rung three is the value §9.6 names, and
 * it fails: `--neutral-wash` in dark is rgba(255,255,255,0.08), so on a raised
 * or object ground the pill's own fill lifts to #303338 and `--text-tertiary`
 * measures 4.14:1 on it, under the 4.5:1 anti-slop.md rule 6 holds dark mode
 * to. `--text-secondary` measures 5.75:1 there and 6.58:1 in light. Every other
 * role clears the bar on its own wash already; neutral is the only one whose
 * ink and ground are both drawn from the same near-grey.
 */
const INK: Record<SignalRole, string> = {
  positive: "text-positive-text",
  caution: "text-caution-text",
  critical: "text-critical-text",
  agent: "text-agent-text",
  info: "text-info-text",
  neutral: "text-ink-2",
};
