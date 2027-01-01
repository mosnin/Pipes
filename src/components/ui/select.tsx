"use client";

import { Checkmark, ChevronDown } from "@/components/ui/icon";
import { useId, useRef, useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/* ==========================================================================
   SELECT (§9.10)

   One value from a short closed list. The trigger is the product's input
   box with a 14px chevron; the list is the product's menu (overlay surface,
   elev-2, 36px rows, a check on the chosen row), so a select looks like the
   field beside it when closed and like every other menu when open. Native
   `<select>` is never used in the product: it renders OS chrome that
   ignores the theme, the radius and the type scale.

   Built on the DropdownMenu primitive rather than a second Radix package, so
   keyboard behaviour (arrows, Home/End, type-ahead, Escape) is the same as
   every menu in the app and there is one implementation to keep right.
   ========================================================================== */

export type SelectOption = {
  value: string;
  label: ReactNode;
  disabled?: boolean;
};

export type SelectProps = {
  value: string;
  onValueChange: (value: string) => void;
  options: readonly SelectOption[];
  /** Shown when `value` matches no option (typically `""`). */
  placeholder?: ReactNode;
  id?: string;
  disabled?: boolean;
  /** `md` is the 36px field control; `sm` is the 32px inline control. */
  size?: "sm" | "md";
  /**
   * `box` is the input box. `quiet` is borderless until hover or focus, for
   * a select that sits inside a table cell and should read as the cell.
   */
  variant?: "box" | "quiet";
  className?: string;
  /** Width of the open list; defaults to the trigger's width. */
  menuClassName?: string;
  align?: "start" | "end";
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
};

export function Select({
  value,
  onValueChange,
  options,
  placeholder = "Choose…",
  id,
  disabled = false,
  size = "md",
  variant = "box",
  className,
  menuClassName,
  align = "start",
  ...aria
}: SelectProps): ReactNode {
  const generated = useId();
  const triggerId = id ?? generated;
  const selected = options.find((option) => option.value === value);

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <button
          type="button"
          id={triggerId}
          data-slot="select-trigger"
          data-value={value}
          aria-label={aria["aria-label"]}
          aria-labelledby={aria["aria-labelledby"]}
          aria-describedby={aria["aria-describedby"]}
          data-invalid={aria["aria-invalid"] || undefined}
          className={cn(
            variant === "box"
              ? cn(
                  // The input box, minus the read-only rule: a button matches
                  // `:read-only`, and an input's read-only state is not a
                  // select's resting state.
                  "w-full border border-border bg-raised text-ink outline-none",
                  "transition-[background-color,border-color,color,box-shadow] duration-[var(--dur-1)] ease-[var(--ease-out)]",
                  "hover:border-border-strong focus-visible:border-accent focus-visible:ring-4 focus-visible:ring-accent/15",
                  "disabled:cursor-not-allowed disabled:text-ink-4",
                )
              : cn(
                  "focus-ring flex w-full items-center rounded-lg border border-transparent bg-transparent text-ink outline-none",
                  "transition-colors duration-150 ease-linear hover:bg-muted focus-visible:bg-muted",
                  "disabled:cursor-not-allowed disabled:opacity-50",
                ),
            "flex items-center justify-between gap-1.5 text-left",
            size === "md"
              ? "h-9 rounded-14 pl-3 pr-2.5 t-body"
              : "h-8 rounded-14 pl-3 pr-2 t-caption",
            variant === "quiet" && "rounded-lg",
            aria["aria-invalid"] &&
              "border-critical-border hover:border-critical-border focus-visible:border-critical-border",
            className,
          )}
        >
          <span
            className={cn(
              "min-w-0 flex-1 truncate",
              selected ? "text-ink" : "text-ink-3",
            )}
          >
            {selected ? selected.label : placeholder}
          </span>
          <span aria-hidden="true" className="shrink-0 text-ink-3">
            <ChevronDown size={14} strokeWidth={1.5} />
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        id={`${triggerId}-list`}
        onCloseAutoFocus={(event) => {
          // Unmount runs after the exit animation. A different field or
          // menu may already have received focus in that time.
          const panel = event.target as HTMLElement;
          const doc = panel.ownerDocument;
          const active = doc.activeElement;
          if (active && active !== doc.body && active !== doc.documentElement && !panel.contains(active)) {
            event.preventDefault();
          }
        }}
        align={align}
        className={cn(
          "max-h-[min(320px,var(--radix-dropdown-menu-content-available-height))]",
          options.length > pageSize
            ? "min-w-[min(296px,calc(100vw-16px))] max-w-[min(420px,calc(100vw-16px))]"
            : "min-w-[var(--radix-dropdown-menu-trigger-width)]",
          menuClassName,
        )}
      >
        <SelectRows value={value} options={options} onValueChange={onValueChange} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Cap the number of Radix items mounted at once. A system may expose thousands
// of paths. Filtering always considers every option, including off-screen ones.
const pageSize = 64;

function SelectRows({ value, options, onValueChange }: Pick<SelectProps, "value" | "options" | "onValueChange">) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(() => Math.max(0, Math.floor(options.findIndex(o => o.value === value) / pageSize)));
  const find = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const long = options.length > pageSize;
  const needle = long ? query.trim().toLowerCase() : "";
  const matches = !needle ? options : options.filter(({ label, value: key }) =>
    key.toLowerCase().includes(needle) || (typeof label === "string" && label.toLowerCase().includes(needle)));
  const first = Math.min(page, Math.max(0, Math.ceil(matches.length / pageSize) - 1)) * pageSize;
  const rows = matches.slice(first, first + pageSize);
  const end = first + rows.length;

  function choosePage(delta: number) {
    setPage(first / pageSize + delta);
    find.current?.focus({ preventScroll: true });
    if (root.current?.parentElement) root.current.parentElement.scrollTop = 0;
  }

  return (
    <div ref={root}>
      {long && (
        <div className="sticky top-0 z-10 grid gap-1 bg-card pb-1">
          <Input
            ref={find}
            autoFocus
            type="search"
            aria-label="Filter options"
            placeholder="Filter by name or path"
            autoComplete="off"
            value={query}
            onChange={(event) => { setPage(0); setQuery(event.target.value); }}
            onKeyDown={(event) => {
              if (event.key === "Escape" || event.key === "Tab") return;
              // Keep text editing separate from the menu's typeahead.
              event.stopPropagation();
              if (event.nativeEvent.isComposing) return;
              if (["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) {
                event.preventDefault();
                const items = root.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]:not([data-disabled])');
                if (!items?.length) return;
                if (event.key === "Enter") items[0].click();
                else items[event.key === "ArrowUp" ? items.length - 1 : 0].focus();
              }
            }}
          />
          <div className="flex items-center justify-between gap-1 text-xs text-ink-3">
            <DropdownMenuItem disabled={!first} onSelect={(event) => { event.preventDefault(); choosePage(-1); }}>
              Previous
            </DropdownMenuItem>
            <span aria-live="polite" className="text-center tabular-nums">
              {end ? `${first + 1}–${end} of ${matches.length}` : "No matches"}
            </span>
            <DropdownMenuItem disabled={end >= matches.length} onSelect={(event) => { event.preventDefault(); choosePage(1); }}>
              Next
            </DropdownMenuItem>
          </div>
        </div>
      )}
      <DropdownMenuRadioGroup value={value} onValueChange={onValueChange}>
        {rows.map((option) => (
          <DropdownMenuRadioItem
            key={option.value}
            value={option.value}
            data-value={option.value}
            disabled={option.disabled}
            multiline
            indicator={<Checkmark aria-hidden="true" size={14} strokeWidth={2} />}
          >
            {option.label}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </div>
  );
}
