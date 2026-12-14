import { Agents, BookOpen, Bot, ClipboardBulletList, Code, CommentAdd, ErrorCircle, Flowchart, Gauge, Grid, History, Key, LifeRing, Lock, Options, Payment, People, Person, PlayCircle, PlugConnected, Pulse, Route, ShieldCheckmark, Stamp, TaskList } from "@/components/ui/icon";
import type { JiggiconComponent } from "@/components/ui/icon";

export interface NavItem {
  href: string;
  label: string;
  icon: JiggiconComponent;
  exact?: boolean;
  /** A live count drawn right-aligned in the row, hidden at zero. */
  count?: "approvals";
}

export interface NavGroup {
  label?: string;
  items: NavItem[];
  adminOnly?: boolean;
}

/** One map of the product, shared by the rail, the breadcrumb and the search palette. */
export const NAV_GROUPS: NavGroup[] = [
  {
    items: [
      { href: "/dashboard", label: "Workflows", icon: Flowchart },
      { href: "/runs", label: "Runs", icon: PlayCircle },
      { href: "/approvals", label: "Approvals", icon: Stamp, count: "approvals" },
      { href: "/models", label: "Models", icon: Route },
      { href: "/templates", label: "Templates", icon: Grid },
      { href: "/onboarding", label: "Get started", icon: TaskList, exact: true }
    ]
  },
  {
    items: [{ href: "/settings", label: "Settings", icon: Options }]
  },
  {
    label: "Operator",
    adminOnly: true,
    items: [
      { href: "/admin", label: "Support", icon: LifeRing, exact: true },
      { href: "/admin/insights", label: "Insights", icon: Gauge },
      { href: "/admin/release", label: "Release", icon: Pulse },
      { href: "/admin/issues", label: "Issues", icon: ClipboardBulletList }
    ]
  }
];

/**
 * The pages behind the one Settings row: listed on /settings, found by search,
 * and named in the breadcrumb. Usage lives on Billing.
 */
export const SETTINGS_ITEMS: NavItem[] = [
  { href: "/settings/account", label: "Account", icon: Person },
  { href: "/settings/collaboration", label: "Members", icon: People },
  { href: "/settings/tokens", label: "API tokens", icon: Key },
  { href: "/settings/connections", label: "Connections", icon: PlugConnected },
  { href: "/settings/agents", label: "Connect an agent", icon: Bot },
  { href: "/settings/security", label: "Security", icon: Lock },
  { href: "/settings/audit", label: "Audit log", icon: History },
  { href: "/settings/trust", label: "Trust", icon: ShieldCheckmark },
  { href: "/settings/rails", label: "Execution rails", icon: ErrorCircle },
  { href: "/settings/decisions", label: "Decisions", icon: Agents },
  { href: "/settings/operations", label: "Assistant settings", icon: Options },
  { href: "/settings/billing", label: "Billing", icon: Payment },
  { href: "/settings/feedback", label: "Feedback", icon: CommentAdd }
];

export const FOOTER_ITEMS: NavItem[] = [
  { href: "/protocol", label: "Protocol", icon: Code, exact: true },
  { href: "/docs", label: "Docs", icon: BookOpen, exact: true }
];

export function navGroupsFor(isAdmin: boolean): NavGroup[] {
  return NAV_GROUPS.filter((group) => isAdmin || !group.adminOnly);
}

export function isActive(item: NavItem, pathname: string): boolean {
  return item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/** The nav entry the current path lives under, for the breadcrumb. */
export function findNavItem(pathname: string): { group?: string; groupHref?: string; item: NavItem } | null {
  for (const item of SETTINGS_ITEMS) if (isActive(item, pathname)) return { group: "Settings", groupHref: "/settings", item };
  for (const group of NAV_GROUPS) {
    for (const item of group.items) if (isActive(item, pathname)) return { group: group.label, item };
  }
  for (const item of FOOTER_ITEMS) if (isActive(item, pathname)) return { item };
  return null;
}
