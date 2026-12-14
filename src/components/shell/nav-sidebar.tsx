"use client";

import Link from "next/link";
import { signOutAndLeave } from "@/lib/auth/client";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useSyncExternalStore, type ReactNode } from "react";
import useSWR from "swr";
import { HookList } from "@/components/rare/hook-sidebar";
import { GetStartedRow } from "@/components/shell/intro";
import { Avatar } from "@/components/ledger/author-stamp";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { ChevronUpDown, DarkTheme, PanelLeft, Payment, People, Person, Search, SignOut } from "@/components/ui/icon";
import { FEEDBACK_ITEM, FOOTER_ITEMS, isActive, navGroupsFor, type NavItem } from "@/components/shell/nav-config";
import { cn } from "@/lib/utils";

export interface ShellUser {
  name: string;
  email: string;
}

interface SidebarProps {
  user: ShellUser;
  workspaceLabel: string;
  plan: string;
  isAdmin: boolean;
  onSearch: () => void;
}

/** A stable hue from a string, so a workspace keeps its colour everywhere. */
export function hueOf(s: string): number {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

/** Podium's workspace logo: the one rounded square in the chassis, a gradient from the name. */
export function WorkspaceLogo({ name, size = 18 }: { name: string; size?: number }): ReactNode {
  const h = hueOf(name);
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center font-semibold text-white"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.28,
        fontSize: size * 0.46,
        background: `linear-gradient(150deg, hsl(${h} 70% 58%), hsl(${(h + 40) % 360} 72% 46%))`,
        boxShadow: "inset 0 0 0 0.5px rgb(0 0 0 / 0.12), inset 0 1px 0 rgb(255 255 255 / 0.25)"
      }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/**
 * Sidebar rows, as in Podium: 30px, 13px medium, 16px icons 10px from the label, a soft fill when current.
 * Adapted from yoji (Apache-2.0); see NOTICE.
 */
const rowBase =
  "press group flex h-[30px] w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent/50";
const rowCls = (active: boolean) =>
  cn(rowBase, active ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground");
const iconCls = "size-4 shrink-0 stroke-[1.7]";

const APPROVALS_POLL_MS = 30_000;

/**
 * Runs waiting for a person to approve a step, polled every 30 seconds and
 * again when the tab comes back into view. A failed read keeps the last count
 * rather than flashing to zero.
 */
function useApprovalsCount(): number {
  const { data } = useSWR<{ count: number }>("/api/runs/count?status=waiting_approval", { refreshInterval: APPROVALS_POLL_MS });
  return typeof data?.count === "number" ? data.count : 0;
}

function NavRow({ item, pathname, count }: { item: NavItem; pathname: string; count?: number }): ReactNode {
  const active = isActive(item, pathname);
  const Icon = item.icon;
  return (
    <Link href={item.href} aria-current={active ? "page" : undefined} className={rowCls(active)}>
      <Icon className={iconCls} />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {count ? (
        <span className="tabular text-xs text-muted-foreground">
          <span className="sr-only">, </span>
          {count > 99 ? "99+" : count}
          <span className="sr-only"> waiting</span>
        </span>
      ) : null}
    </Link>
  );
}

function Section({ title, children }: { title?: string; children: ReactNode }): ReactNode {
  return (
    <section>
      {title ? (
        <div className="flex items-center px-2 pb-1.5 pt-5">
          <h2 className="text-[12px] font-medium text-muted-foreground">{title}</h2>
        </div>
      ) : null}
      {/* Titled sections get the hook rail, tying each row to its section; the top group stays plain, as in Podium. */}
      {title ? <HookList className="space-y-[2px]">{children}</HookList> : <div className="space-y-[2px]">{children}</div>}
    </section>
  );
}

const subscribeNothing = (): (() => void) => () => {};

function ThemeButton({ className }: { className?: string }): ReactNode {
  const { resolvedTheme, setTheme } = useTheme();
  // The server cannot know the theme, so the label settles after mount.
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const dark = mounted && resolvedTheme === "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(dark ? "light" : "dark")}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      title="Toggle theme"
      className={cn("press flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground", className)}
    >
      <DarkTheme className="size-[16px]" strokeWidth={1.7} />
    </button>
  );
}

/** The workspace switcher: logo, name, chevrons; the menu holds the account and sign out. */
function WorkspaceMenu({ user, workspaceLabel, plan, up, children }: { user: ShellUser; workspaceLabel: string; plan: string; up?: boolean; children: ReactNode }): ReactNode {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" side={up ? "top" : "bottom"} className="w-[232px]">
        <div className="flex items-center gap-2 px-2 pb-2 pt-1">
          <span className="flex size-6 shrink-0 overflow-hidden rounded-full">
            <Avatar label={user.name} kind="human" imageUrl={null} size={24} />
          </span>
          <div className="min-w-0 text-xs">
            <div className="truncate font-medium text-foreground">{user.name}</div>
            <div className="truncate text-muted-foreground">{user.email}</div>
          </div>
        </div>
        <DropdownMenuSeparator />
        <div className="flex items-center gap-2.5 px-2 py-1.5 text-[13px]">
          <WorkspaceLogo name={workspaceLabel} />
          <span className="min-w-0 flex-1 truncate">{workspaceLabel}</span>
          <span className="text-xs text-muted-foreground">{plan}</span>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings/account">
            <Person />
            Account
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/settings/collaboration">
            <People />
            Invite members
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/settings/billing">
            <Payment />
            Billing and usage
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={FEEDBACK_ITEM.href}>
            <FEEDBACK_ITEM.icon />
            {FEEDBACK_ITEM.label}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {FOOTER_ITEMS.map(({ href, label, icon: Icon }) => (
          <DropdownMenuItem key={href} asChild>
            <Link href={href}>
              <Icon />
              {label}
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOutAndLeave()}>
          <SignOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Podium's sidebar: 236px (200px under 1240px) straight on the canvas, no card behind it. Under 980px the rail takes its place; on phones it becomes a drawer. */
export function NavSidebar({
  user,
  workspaceLabel,
  plan,
  isAdmin,
  onSearch,
  onCollapse,
  drawerOpen,
  onCloseDrawer
}: SidebarProps & { onCollapse: () => void; drawerOpen: boolean; onCloseDrawer: () => void }): ReactNode {
  const pathname = usePathname();
  const approvals = useApprovalsCount();
  const counts: Record<NonNullable<NavItem["count"]>, number> = { approvals };

  return (
    <>
      {drawerOpen ? (
        <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 bg-black/40 backdrop-blur-[2px] md:hidden" onClick={onCloseDrawer} />
      ) : null}
      <aside
        aria-label="Sidebar"
        className={cn(
          "shell-side flex w-[236px] shrink-0 flex-col overflow-hidden px-2.5 pb-2.5 pt-4 max-[1240px]:w-[200px] md:max-[980px]:hidden",
          drawerOpen
            ? "max-md:fixed max-md:inset-y-2 max-md:left-2 max-md:z-40 max-md:w-[272px] max-md:rounded-[14px] max-md:bg-canvas max-md:shadow-float max-md:[animation:t-enter_350ms_var(--ease-drawer)_both]"
            : "max-md:hidden"
        )}
      >
        <div className="relative flex h-9 items-center gap-1 pl-2 pr-0.5">
          <WorkspaceMenu user={user} workspaceLabel={workspaceLabel} plan={plan}>
            <button type="button" className="press -ml-1 flex min-w-0 items-center gap-[7px] rounded-lg px-1 py-0.5 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-accent/50">
              <WorkspaceLogo name={workspaceLabel} />
              <span className="truncate text-[14px] font-semibold tracking-[-0.01em]">{workspaceLabel}</span>
              <ChevronUpDown className="size-[13px] shrink-0 text-muted-foreground" strokeWidth={1.8} />
            </button>
          </WorkspaceMenu>
          <div className="ml-auto flex items-center gap-0.5">
            <button
              type="button"
              onClick={onSearch}
              aria-label="Search (⌘K)"
              title="Search  ⌘K"
              className="press flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Search className="size-[15px]" strokeWidth={1.8} />
            </button>
            <button
              type="button"
              onClick={onCollapse}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="press flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground max-md:hidden"
            >
              <PanelLeft className="size-[15px]" strokeWidth={1.8} />
            </button>
          </div>
        </div>

        <nav aria-label="Pipes" className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-5 pt-3 [mask-image:linear-gradient(to_bottom,rgb(0_0_0)_calc(100%-24px),transparent)]">
          {navGroupsFor(isAdmin).map((group, index) => (
            <Section key={group.label ?? `group-${index}`} title={group.label}>
              {index === 0 ? <GetStartedRow rowClassName={rowCls} /> : null}
              {group.items.filter((item) => item.href !== "/onboarding").map((item) => (
                <NavRow key={item.href} item={item} pathname={pathname} count={item.count ? counts[item.count] : undefined} />
              ))}
            </Section>
          ))}
        </nav>

        {/* The foot, as in Podium: one 44px account row (opening the workspace menu upward, which also holds Protocol and Docs), then the theme toggle. The nav above fades out over its last 24px, so a long list dissolves rather than butting into it. */}
        <div className="flex items-center gap-1 pt-2">
          <WorkspaceMenu user={user} workspaceLabel={workspaceLabel} plan={plan} up>
            <button type="button" className="press flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-accent/50">
              <span className="flex size-7 shrink-0 overflow-hidden rounded-full">
                <Avatar label={user.name} kind="human" imageUrl={null} size={28} />
              </span>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-[13px] font-medium text-foreground">{user.name}</span>
                <span className="block truncate text-[12px] text-muted-foreground">{workspaceLabel}</span>
              </span>
            </button>
          </WorkspaceMenu>
          <ThemeButton className="shrink-0" />
        </div>
      </aside>
    </>
  );
}

/** The sidebar folded to an 84px rail of icons on the canvas. The editor starts here, for canvas room. */
export function NavRail({ workspaceLabel, isAdmin, onExpand, onSearch, className }: { workspaceLabel: string; isAdmin: boolean; onExpand: () => void; onSearch: () => void; className?: string }): ReactNode {
  const pathname = usePathname();
  const railCls = (active: boolean) =>
    cn(
      "press flex size-[30px] shrink-0 items-center justify-center rounded-lg",
      active ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
    );
  const groups = navGroupsFor(isAdmin);
  return (
    <nav aria-label="Sidebar" className={cn("shell-side flex w-21 shrink-0 flex-col items-center gap-[2px] overflow-y-auto pb-2.5 pt-4 max-md:hidden", className)}>
      <button type="button" onClick={onExpand} className="press group relative mb-2 flex size-9 shrink-0 items-center justify-center rounded-lg hover:bg-muted" aria-label="Expand sidebar" title="Expand sidebar">
        <span className="group-hover:hidden">
          <WorkspaceLogo name={workspaceLabel} size={22} />
        </span>
        <PanelLeft className="hidden size-[17px] text-muted-foreground group-hover:block" />
      </button>
      <button type="button" onClick={onSearch} className={railCls(false)} title="Search" aria-label="Search">
        <Search className={iconCls} />
      </button>
      {groups.map((group, index) => (
        <div key={group.label ?? index} className="flex flex-col items-center gap-[2px]">
          <div className="my-1 h-px w-6 bg-border" />
          {group.items.map((item) => {
            const active = isActive(item, pathname);
            const Icon = item.icon;
            return (
              <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={railCls(active)} title={item.label} aria-label={item.label}>
                <Icon className={iconCls} />
              </Link>
            );
          })}
        </div>
      ))}
      <ThemeButton className="mt-auto size-[30px] shrink-0" />
    </nav>
  );
}
