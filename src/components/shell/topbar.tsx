"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight, Navigation, Search } from "@/components/ui/icon";
import { ActivityMenu } from "./activity";
import { findNavItem } from "@/components/shell/nav-config";
import { cn } from "@/lib/utils";

interface Crumb {
  label: string;
  href?: string;
  /** Set in mono: an identifier rather than a name. */
  mono?: boolean;
}

/** Sub-pages of a workflow that get a named crumb rather than a deslugified segment. */
const SYSTEM_SECTIONS: Record<string, string> = { runs: "Runs", triggers: "Triggers", rails: "Rails", memory: "Memory", handoff: "Handoff" };

function deslugify(slug: string): string {
  const words = slug.replace(/[-_]/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Workflow names already read this session, shown at once while the current name is read again. */
const workflowNames = new Map<string, string>();

/** The workflow's name for the crumb; `null` until it loads (or if it cannot), when the id stands in. */
function useWorkflowName(systemId: string | undefined): string | null {
  const [name, setName] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    if (!systemId) return;
    let live = true;
    fetch(`/api/search/workflows/${encodeURIComponent(systemId)}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!live || !json?.ok || typeof json.data?.name !== "string") return;
        workflowNames.set(systemId, json.data.name);
        setName({ id: systemId, name: json.data.name });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [systemId]);
  if (!systemId) return null;
  return (name?.id === systemId ? name.name : null) ?? workflowNames.get(systemId) ?? null;
}

/**
 * Podium's view header: a 52px bar at the top of the view card, the breadcrumb as its title (14px medium, the earlier
 * crumbs muted before it, standing as the subtitle). No section icon. Adapted from yoji (Apache-2.0); see NOTICE.
 */
export function Topbar({ onMenu, onSearch }: { onMenu: () => void; onSearch: () => void }): ReactNode {
  const pathname = usePathname();
  const match = findNavItem(pathname);
  const systemId = pathname.startsWith("/systems/") ? pathname.split("/").filter(Boolean)[1] : undefined;
  const workflowName = useWorkflowName(systemId);
  const crumbs: Crumb[] = [];

  if (pathname.startsWith("/systems/")) {
    const segments = pathname.split("/").filter(Boolean);
    crumbs.push({ label: "Workflows", href: "/dashboard" });
    crumbs.push(
      workflowName
        ? { label: workflowName, href: `/systems/${segments[1]}` }
        : { label: segments[1] ?? "Workflow", href: `/systems/${segments[1]}`, mono: true }
    );
    if (segments[2]) crumbs.push({ label: SYSTEM_SECTIONS[segments[2]] ?? deslugify(segments[2]) });
  } else if ((pathname.startsWith("/runs/") || pathname.startsWith("/projects/")) && match) {
    // A single run: Runs, then the run's id, which is an identifier and set in mono.
    const runId = pathname.split("/").filter(Boolean)[1];
    crumbs.push({ label: match.item.label, href: match.item.href });
    if (runId) crumbs.push({ label: runId.startsWith("prj_") ? "Project " + runId.slice(4, 12) : runId, mono: true });
  } else if (match) {
    if (match.group) crumbs.push({ label: match.group, href: match.groupHref });
    crumbs.push({ label: match.item.label, href: match.item.href });
  } else {
    crumbs.push({ label: deslugify(pathname.split("/").filter(Boolean).pop() ?? "Home") });
  }

  return (
    <header className="workspace-topbar flex h-13 shrink-0 items-center gap-2.5 border-b border-border px-3 md:pl-6 md:pr-3.5 md:max-[980px]:pl-4 md:max-[980px]:pr-2.5">
      <button
        type="button"
        onClick={onMenu}
        aria-label="Open menu"
        className="press -ml-1 flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground md:hidden"
      >
        <Navigation className="size-[18px]" />
      </button>
      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex min-w-0 items-center">
          {crumbs.map((crumb, index) => {
            const isLast = index === crumbs.length - 1;
            return (
              <li key={`${crumb.label}-${index}`} className={cn("flex min-w-0 items-center", !isLast && "hidden sm:flex")}>
                {index > 0 ? <ChevronRight animate="none" aria-hidden="true" strokeWidth={1.6} className="mx-1 hidden size-[14px] shrink-0 text-faint sm:block" /> : null}
                {crumb.href && !isLast ? (
                  <Link
                    href={crumb.href}
                    className={cn("truncate rounded-lg text-[14px] text-muted-foreground transition-colors duration-150 hover:text-foreground", crumb.mono && "font-mono text-[13px]")}
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <span aria-current={isLast ? "page" : undefined} className={cn("truncate text-[14px] font-medium tracking-[-0.02em] text-foreground", crumb.mono && "font-mono text-[13px]")}>
                    {crumb.label}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      <button
        type="button"
        onClick={onSearch}
        aria-label="Search"
        className="press flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground md:hidden"
      >
        <Search className="size-[17px]" />
      </button>
      <ActivityMenu />
    </header>
  );
}
