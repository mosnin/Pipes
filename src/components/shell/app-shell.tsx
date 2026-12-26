"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { NavSidebar, type ShellUser } from "./nav-sidebar";
import { ShellPreferences, type Profile } from "./preferences";
import { SearchDialog, useSearchDialog } from "./search-dialog";
import { Topbar } from "./topbar";
import { ToastProvider } from "@/components/ui/toast";
import { CelebrationCard, IntroCard } from "./intro";
import { OnboardingProvider } from "@/lib/onboarding";

export type { ShellUser };

export function ClientAppShell({ user, workspaceLabel, plan, isAdmin, children, ...profile }: Profile & {
  user: ShellUser;
  workspaceLabel: string;
  plan: string;
  isAdmin: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const search = useSearchDialog();
  const [drawer, setDrawer] = useState(false);
  useEffect(() => setDrawer(false), [pathname]);

  return (
    <ToastProvider>
      <OnboardingProvider>
        <ShellPreferences {...profile} operator={isAdmin}>
          <a href="#main" className="sr-only rounded-lg bg-card px-4 text-sm font-medium shadow-float focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:inline-flex focus:h-9 focus:items-center">
            Skip to content
          </a>
          <NavSidebar {...{ user, workspaceLabel, plan, isAdmin }} onSearch={search.open}
            drawerOpen={drawer} onOpen={() => setDrawer(true)} onClose={() => setDrawer(false)} />
          <div className="workspace-canvas flex min-w-0 flex-1 flex-col overflow-hidden">
            <Topbar onMenu={() => setDrawer(true)} onSearch={search.open} />
            <main id="main" tabIndex={-1} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto outline-none">
              {children}
            </main>
          </div>
          <SearchDialog controller={search} isAdmin={isAdmin} />
          <IntroCard />
          <CelebrationCard workspaceLabel={workspaceLabel} />
        </ShellPreferences>
      </OnboardingProvider>
    </ToastProvider>
  );
}
