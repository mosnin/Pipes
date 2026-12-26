"use client";

import { SurfaceButton } from "@/components/ui/button";
import Link from "next/link";
import { NavigationDrawer } from "@/components/ui/dialog";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useRef, type ReactNode } from "react";
import useSWR from "swr";
import type { reviews } from "@/domain/cloud/overview";
import { signOutAndLeave } from "@/lib/auth/client";
import { GetStartedRow } from "./intro";
import { useShell } from "./preferences";
import { WorkspaceMenu } from "./workspace-menu";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { ChevronDown, DarkTheme, Dismiss, More, Options, PanelLeft, Payment, Person, Search, SignOut } from "@/components/ui/icon";
import { FEEDBACK_ITEM, FOOTER_ITEMS, SETTINGS_ITEMS, isActive, navGroupsFor, type NavItem } from "./nav-config";

export interface ShellUser { name: string; email: string }
type SidebarProps = {
  user: ShellUser;
  workspaceLabel: string;
  plan: string;
  isAdmin: boolean;
  onSearch: () => void;
  onClose: () => void;
  onOpen: () => void;
  drawerOpen: boolean;
};

export function SideResizer({ width, change }: { width: number; change: (width: number) => void }) {
  const origin = useRef<{ x: number; width: number } | null>(null);
  const resize = (n: number) => change(Math.round(Math.max(204, Math.min(360, n))));
  return <div className="fabric-resizer" role="separator" aria-label="Resize sidebar" aria-orientation="vertical"
    tabIndex={0} aria-valuemin={204} aria-valuemax={360} aria-valuenow={width}
    onPointerDown={(e) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.focus();
      origin.current = { x: e.clientX, width };
    }}
    onPointerMove={(e) => {
      if (!origin.current) return;
      const n = origin.current.width + e.clientX - origin.current.x;
      resize([232, 264, 320].find((value) => Math.abs(value - n) < 4) ?? n);
    }}
    onLostPointerCapture={() => { origin.current = null; }}
    onDoubleClick={() => resize(232)}
    onKeyDown={(e) => {
      const amount = e.shiftKey ? 32 : 8;
      const next = ({ ArrowLeft: width - amount, ArrowRight: width + amount, Home: 204, End: 360,
        Escape: origin.current?.width, Enter: 232 } as Record<string, number | undefined>)[e.key];
      if (next != null) {
        e.preventDefault();
        if (e.key === "Escape") origin.current = null;
        resize(next);
      }
    }} />;
}

function Account({ user, rail }: { user: ShellUser; rail?: boolean }) {
  const { resolvedTheme, setTheme } = useTheme();
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <SurfaceButton surface="account" title={user.name} aria-label="Account menu">
        <span className="fabric-avatar">{(user.name || user.email).slice(0, 1).toUpperCase()}</span>
        {!rail && <><span className="min-w-0 flex-1 truncate text-left">{user.name || user.email}</span><More className="size-4" /></>}
      </SurfaceButton>
    </DropdownMenuTrigger>
    <DropdownMenuContent side="top" align="start" className="w-60" outline>
      <p className="truncate px-2 py-1.5 text-xs text-muted-foreground">{user.email}</p>
      <DropdownMenuItem asChild><Link href="/settings/account"><Person />Account</Link></DropdownMenuItem>
      <DropdownMenuItem asChild><Link href="/settings/preferences"><Options />Preferences</Link></DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
        <DarkTheme />Switch to {resolvedTheme === "dark" ? "light" : "dark"} mode
      </DropdownMenuItem>
      <DropdownMenuItem asChild><Link href="/settings/billing"><Payment />Billing and usage</Link></DropdownMenuItem>
      <DropdownMenuSeparator />
      {[...FOOTER_ITEMS, FEEDBACK_ITEM].map(({ href, label, icon: Icon }) => (
        <DropdownMenuItem key={href} asChild><Link href={href}><Icon />{label}</Link></DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => void signOutAndLeave()}><SignOut />Sign out</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

function Section({ name, children }: { name?: string; children: ReactNode }) {
  const { settings: { closed }, update } = useShell();
  const isClosed = name ? closed.includes(name) : false;
  return <section>
    {name && <SurfaceButton type="button" surface="group" aria-expanded={!isClosed}
      onClick={() => update({ closed: isClosed ? closed.filter((s) => s !== name) : [...closed, name] })}>
      {name}<ChevronDown className="size-3" />
    </SurfaceButton>}
    {!isClosed && children}
  </section>;
}

function Navigation({ user, workspaceLabel, plan, isAdmin, onSearch, onOpen, onClose, mobile, rail }: SidebarProps & { mobile?: boolean; rail?: boolean }) {
  const { settings, update } = useShell();
  const pathname = usePathname();
  const groups = navGroupsFor(isAdmin);
  const { data } = useSWR<{ count: number }>("/api/runs/count?status=waiting_approval", { refreshInterval: settings.refresh === "manual" ? 0 : 30_000 });
  const { data: decisions } = useSWR<Awaited<ReturnType<typeof reviews>>>("/api/cloud?reviews");
  const pinned = settings.shortcuts.flatMap((href) => [...groups.flatMap((g) => g.items), ...SETTINGS_ITEMS].filter((item) => item.href === href));
  const row = (item: NavItem) => {
    const current = isActive(item, pathname);
    const count = item.count === "approvals" ? (data?.count ?? 0) + (decisions?.items.length ?? 0) : undefined;
    return <Link key={item.href} href={item.href} className="fabric-row" title={rail ? item.label : undefined}
      prefetch={false} aria-current={current ? "page" : undefined} aria-label={rail ? item.label : undefined} onClick={onClose}>
      <item.icon />
      {!rail && <><span>{item.label}</span>{!!count && <small>{count > 99 ? "99+" : count}</small>}</>}
    </Link>;
  };
  const toggle = () => {
    if (mobile) onClose();
    else if (window.matchMedia("(max-width: 980px)").matches) onOpen();
    else update({ rail: !rail });
  };
  const label = mobile ? "Close menu" : rail ? "Expand sidebar" : "Collapse sidebar";
  const pinnedUrls = pinned.map((item) => item.href);
  return <>
    <div className="fabric-sidehead">
      <WorkspaceMenu name={workspaceLabel} plan={plan} rail={rail} />
      <SurfaceButton surface="icon" onClick={toggle} title={label} aria-label={label}>{mobile ? <Dismiss /> : <PanelLeft />}</SurfaceButton>
    </div>
    <nav aria-label="Workspace" className="fabric-sections">
      <SurfaceButton surface="row" type="button" title="Search" aria-label="Search workspace" onClick={() => { onClose(); onSearch(); }}>
        <Search />{!rail && <><span>Search</span><kbd>⌘ K</kbd></>}
      </SurfaceButton>
      {pinned.length > 0 && <Section name={rail ? undefined : "Pinned"}>{pinned.map(row)}</Section>}
      {groups.map((group, index) => {
        const items = group.items.filter((item) => item.href !== "/settings" && item.href !== "/onboarding"
          && !pinnedUrls.includes(item.href) && (!settings.hidden.includes(item.href) || isActive(item, pathname)));
        return items.length ? <Section name={rail ? undefined : group.label} key={group.label ?? index}>{items.map(row)}</Section> : null;
      })}
    </nav>
    <div className="fabric-sidefoot">
      {!rail && !settings.hidden.includes("/onboarding") && <GetStartedRow rowClassName={() => "fabric-row"} />}
      {!rail && row(FOOTER_ITEMS[1])}
      {row({ href: "/settings", label: "Settings", icon: Options })}
      <Account user={user} rail={rail} />
    </div>
  </>;
}

export function NavSidebar(props: SidebarProps) {
  const { settings, update } = useShell();
  return <>
    {!settings.rail && <div className="fabric-side fabric-full" style={{ width: settings.width }}>
      <Navigation {...props} />
      <SideResizer width={settings.width} change={(width) => update({ width })} />
    </div>}
    <div className={"fabric-side fabric-rail" + (settings.rail ? "" : " fabric-tablet")}><Navigation {...props} rail /></div>
    <NavigationDrawer title="Workspace navigation" open={props.drawerOpen} onOpenChange={(value) => value ? props.onOpen() : props.onClose()}>
      <Navigation {...props} mobile />
    </NavigationDrawer>
  </>;
}
