"use client";

/**
 * Grouped lists, as in Podium: the way a page lists things inside the view card. Groups sit under 36px sticky headers
 * (a chevron that folds them, the title, a count, and an add and a hide control that appear on hover); rows are 40px,
 * title first, meta as outlined pills, a value or actions on the right. Folded and hidden groups are remembered per
 * list on this device. Not to be confused with `grouped-list.tsx`, the inset list for short settings-style groups.
 * Adapted from yoji (Apache-2.0); see NOTICE.
 */
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Add, ChevronDown, Dismiss } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

function read(key: string): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function write(key: string, v: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* private mode: the choice lasts for this page only */
  }
}

/** Folded and hidden groups for one list, remembered on this device (read after mount, so the server render matches). */
export function useGroupState(list: string) {
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    setFolded(new Set(read(`pipes.groups.${list}.folded`)));
    setHidden(new Set(read(`pipes.groups.${list}.hidden`)));
  }, [list]);
  const toggle = useCallback(
    (id: string) =>
      setFolded((s) => {
        const n = new Set(s);
        if (!n.delete(id)) n.add(id);
        write(`pipes.groups.${list}.folded`, [...n]);
        return n;
      }),
    [list],
  );
  const hide = useCallback(
    (id: string, on: boolean) =>
      setHidden((s) => {
        const n = new Set(s);
        if (on) n.add(id);
        else n.delete(id);
        write(`pipes.groups.${list}.hidden`, [...n]);
        return n;
      }),
    [list],
  );
  return { folded, hidden, toggle, hide };
}

export type GroupState = ReturnType<typeof useGroupState>;

/**
 * The list: groups stop at an 1100px line, so values stay near their titles. Hidden groups wait in a tray at the end.
 * `bleed` is for a list inside a padded page (settings, Runs): it reaches out over the page's gutter so the rows stay
 * full bleed and their titles line up with the page's own text. `flush` drops the list's own space above and below,
 * for a list that sits among other sections and is spaced by them.
 */
export function GroupList({ state, hiddenLabels, children, className, bleed, flush, "aria-label": label }: { state?: GroupState; hiddenLabels?: Record<string, string>; children: ReactNode; className?: string; bleed?: boolean; flush?: boolean; "aria-label"?: string }): ReactNode {
  const tray = state ? [...state.hidden].filter((id) => hiddenLabels?.[id]) : [];
  return (
    <div aria-label={label} role={label ? "region" : undefined} className={cn("max-w-275", flush ? "" : "pb-12 pt-2.5", bleed && "-mx-6 max-[980px]:-mx-4", className)}>
      {children}
      {tray.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 px-6 pb-6 pt-3.5 text-xs text-faint max-[980px]:px-4">
          <span className="mr-1">Hidden</span>
          {tray.map((id) => (
            <button key={id} type="button" onClick={() => state?.hide(id, false)} className="press inline-flex h-6.5 items-center rounded-lg border border-border px-2.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Show ${hiddenLabels?.[id]}`}>
              {hiddenLabels?.[id]}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * One group. The header's button is the fold toggle (`aria-expanded`); the count follows the title. Without rows the
 * group shows its one-line `empty`, or nothing at all when there is no `empty` to say.
 */
export function Group({
  id,
  title,
  count,
  state,
  onAdd,
  addLabel,
  note,
  empty,
  children,
}: {
  id: string;
  title: string;
  count?: number;
  state?: GroupState;
  onAdd?: () => void;
  addLabel?: string;
  note?: ReactNode;
  empty?: ReactNode;
  children?: ReactNode;
}): ReactNode {
  const has = Array.isArray(children) ? children.some(Boolean) : !!children;
  if (state?.hidden.has(id)) return null;
  if (!has && !empty) return null;
  const folded = !!state?.folded.has(id);
  const bodyId = `group-${id}`;
  return (
    <section className={cn("mt-1.5 first:mt-0", folded && "group-folded")}>
      <div className="group/gh sticky top-0 z-10 flex h-9 items-center gap-1 bg-background pl-6 pr-3.5 max-[980px]:pl-4">
        <h2 className="min-w-0">
          <button type="button" onClick={() => state?.toggle(id)} aria-expanded={!folded} aria-controls={bodyId} disabled={!state} className="press -ml-4 flex h-7 min-w-0 items-center gap-1.5 rounded-lg pr-1.5 t-caption-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-accent/50">
            <span className={cn("group-chevron flex shrink-0 text-faint", !state && "invisible")}>
              <ChevronDown className="size-3" />
            </span>
            <span className="truncate">{title}</span>
            {count !== undefined ? <span className="tabular text-xs font-normal text-faint">{count.toLocaleString("en-US")}</span> : null}
          </button>
        </h2>
        {onAdd ? (
          <button type="button" onClick={onAdd} aria-label={addLabel} title={addLabel} className="press flex size-6 shrink-0 items-center justify-center rounded-lg text-faint opacity-0 hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover/gh:opacity-100 [@media(hover:none)]:opacity-100">
            <Add className="size-3.5" />
          </button>
        ) : null}
        <span className="ml-auto flex min-w-0 items-center gap-1">
          {note ? <span className="truncate text-xs text-faint">{note}</span> : null}
          {state ? (
            <button type="button" onClick={() => state.hide(id, true)} aria-label={`Hide ${title}`} title={`Hide ${title}`} className="press flex size-6 shrink-0 items-center justify-center rounded-lg text-faint opacity-0 hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover/gh:opacity-100">
              <Dismiss className="size-3.5" />
            </button>
          ) : null}
        </span>
      </div>
      <div className="group-rows" id={bodyId}>
        <div inert={folded}>{has ? children : <div className="t-caption px-6 py-7 text-faint max-[980px]:px-4">{empty}</div>}</div>
      </div>
    </section>
  );
}

/**
 * One row: a leading control or mark, the title, meta pills, and a value or actions on the right. 40px (36px dense,
 * 44px on touch); on phones the pills drop under the title. With `href` or `onClick` the title is a link or button
 * stretched over the whole row, so the lead and the actions in `right` stay real controls beside it.
 */
export function GroupRow({
  lead,
  title,
  meta,
  right,
  href,
  onClick,
  label,
  dense,
  muted,
}: {
  lead?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  right?: ReactNode;
  href?: string;
  onClick?: () => void;
  label?: string;
  dense?: boolean;
  muted?: boolean;
}): ReactNode {
  const stretch = "text-left outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent";
  const text = cn("t-caption min-w-0 max-w-full truncate", muted ? "text-muted-foreground" : "text-foreground");
  return (
    <div className={cn("group/row relative flex w-full items-center gap-3 px-6 transition-colors duration-150 hover:bg-row-hover max-[980px]:px-4 [@media(pointer:coarse)]:min-h-11", dense ? "min-h-9 py-1" : "min-h-10 py-1.5")}>
      {lead ? <span className="relative z-10 flex w-6 shrink-0 justify-center text-muted-foreground">{lead}</span> : null}
      <span className="flex min-w-0 flex-1 items-center gap-x-3 gap-y-1 max-sm:flex-col max-sm:items-start">
        {href ? (
          <Link href={href} className={cn(text, stretch)} aria-label={label}>
            {title}
          </Link>
        ) : onClick ? (
          <button type="button" onClick={onClick} className={cn(text, stretch)} aria-label={label}>
            {title}
          </button>
        ) : (
          <span className={text}>{title}</span>
        )}
        {meta ? <span className="flex min-w-0 max-w-full shrink items-center gap-1.5 overflow-hidden">{meta}</span> : null}
      </span>
      {right ? <span className="relative z-10 flex shrink-0 items-center gap-2">{right}</span> : null}
    </div>
  );
}

/** A meta pill: 22px, outlined, 12px. `tone` colours the text for a state that matters. */
export function MetaPill({ icon, children, tone, mono }: { icon?: ReactNode; children: ReactNode; tone?: "live" | "warn" | "late"; mono?: boolean }): ReactNode {
  return (
    <span
      className={cn(
        "inline-flex h-5.5 min-w-0 max-w-72 items-center gap-1 rounded-full border border-border px-2 text-xs whitespace-nowrap",
        "[&_svg]:size-3 [&_svg]:shrink-0",
        mono && "t-mono-micro",
        tone === "live" ? "text-floor" : tone === "warn" ? "text-queued" : tone === "late" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {icon}
      <span className="truncate">{children}</span>
    </span>
  );
}

/** Loading: rows in the real row geometry, bars shimmering. */
export function GroupSkeleton({ rows = 3, title = true }: { rows?: number; title?: boolean }): ReactNode {
  return (
    <div aria-hidden className="mt-1.5">
      {title ? (
        <div className="flex h-9 items-center pl-6 max-[980px]:pl-4">
          <span className="t-skel h-2.5 w-24 rounded-full" />
        </div>
      ) : null}
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-10 items-center gap-3 px-6 max-[980px]:px-4">
          <span className="t-skel size-4 shrink-0 rounded-lg" />
          <span className="t-skel h-2.5 rounded-full" style={{ width: `${38 - i * 7}%` }} />
          <span className="t-skel ml-auto h-2.5 w-12 rounded-full" />
        </div>
      ))}
    </div>
  );
}
