"use client";

import { SurfaceButton } from "@/components/ui/button";
import Link from "next/link";
import { useEffect, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { Bell, Checkmark, Options } from "@/components/ui/icon";
import { useShell, type Preferences } from "./preferences";
import type { Activity } from "@/domain/cloud/overview";

export function isCloudKey(key: unknown) {
  if (Array.isArray(key)) return key[0] === "/api/studio" || key[0] === "/api/studio?history" || key[0] === "/api/models";
  return typeof key === "string" && (key === "/api/cloud" || key === "/api/cloud/metrics" || key.startsWith("/api/cloud?") || key.startsWith("/api/cloud/directory?") || key.startsWith("/api/runs/count") || key.startsWith("/api/loops/") || key.startsWith("/api/observations?"));
}

/** One connection for the whole visible shell. Fall back to bounded revalidation on errors. */
export function useLiveWorkspace() {
  const { settings: { refresh }, workspaceId } = useShell();
  const { mutate } = useSWRConfig();
  const [state, setState] = useState("Connecting");
  useEffect(() => {
    if (refresh === "manual" || !workspaceId) return;
    let stream: EventSource | undefined;
    let fallback: ReturnType<typeof setInterval> | undefined;
    let coalesce: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    const revalidate = () => {
      if (coalesce || document.hidden) return;
      coalesce = setTimeout(() => {
        coalesce = undefined;
        last = Date.now();
        void mutate(isCloudKey);
      }, Math.max(0, last + 1500 - Date.now()));
    };
    const poll = () => {
      setState("Periodic updates");
      fallback ??= setInterval(revalidate, 30_000);
    };
    const disconnect = () => {
      stream?.close();
      stream = undefined;
      clearTimeout(coalesce);
      coalesce = undefined;
      clearInterval(fallback);
      fallback = undefined;
    };
    const connect = () => {
      disconnect();
      if (document.hidden) return;
      if (refresh === "economy" || !window.EventSource) return poll();
      stream = new EventSource("/api/cloud/live?workspace=" + encodeURIComponent(workspaceId));
      stream.onmessage = (event) => {
        if (event.data !== "connected" && event.data !== "changed") return;
        clearInterval(fallback);
        fallback = undefined;
        setState("Live");
        revalidate();
      };
      stream.onerror = poll;
    };
    connect();
    document.addEventListener("visibilitychange", connect);
    return () => {
      disconnect();
      document.removeEventListener("visibilitychange", connect);
    };
  }, [mutate, refresh, workspaceId]);
  return refresh === "manual" ? "Manual updates" : state;
}

export function ActivityMenu() {
  const { settings, update } = useShell();
  const state = useLiveWorkspace();
  const [open, setOpen] = useState(false);
  const { data, error, mutate } = useSWR<Activity[]>(settings.alerts !== "none" ? "/api/cloud?activity" : null);
  return <ActivityList settings={settings} update={update} data={data} error={!!error} state={state} open={open} setOpen={setOpen} mutate={mutate} />;
}

export function ActivityList({ settings, update, data, error, state, open, setOpen, mutate, sample = false }: {
  settings: Preferences; update: (patch: Partial<Preferences>) => void; data?: Activity[]; error: boolean; state: string;
  open: boolean; setOpen: (open: boolean) => void; mutate: () => void; sample?: boolean;
}) {
  const ItemLink = sample ? "a" : Link;
  const rows = (data ?? []).filter(({ topic }) => settings.alerts === "all" || topic === "review" || topic === "issue");
  const unread = rows.filter((row) => row.at > settings.seen).length;
  const readTo = (at: number) => update({ seen: Math.max(settings.seen, at) });
  return <DropdownMenu open={open} onOpenChange={(next) => { setOpen(next); if (next && settings.alerts !== "none") void mutate(); }}>
    <DropdownMenuTrigger asChild>
      <SurfaceButton type="button" surface="icon" className="relative" title="Notifications" aria-label={unread ? "Notifications, " + unread + " unread" : "Notifications"}>
        <Bell />
        {unread > 0 && <span aria-hidden className="fabric-unread-count">{unread}</span>}
      </SurfaceButton>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-80 max-w-[92vw]" outline>
      <DropdownMenuLabel className="flex items-center gap-2"><span className="flex-1 t-body font-medium text-foreground">Notifications</span>{state}</DropdownMenuLabel>
      {unread > 0 && <DropdownMenuItem onSelect={(e) => { e.preventDefault(); readTo(rows[0].at); }}><Checkmark />Mark all as read ({unread})</DropdownMenuItem>}
      <DropdownMenuSeparator />
      {settings.alerts === "none" ? <p className="px-2 py-3 text-xs">Notifications are off on this device.</p> : error
        ? <DropdownMenuItem onSelect={(e) => { e.preventDefault(); void mutate(); }}>Could not load activity. Retry</DropdownMenuItem>
        : !rows.length ? <p className="px-2 py-3 text-xs text-muted-foreground">{data ? "No recent updates" : "Checking activity…"}</p>
        : rows.map((item) => <DropdownMenuItem asChild key={item.id} multiline>
          <ItemLink href={(sample ? "#" : "") + item.href} onClick={() => readTo(item.at)}>
            <span className="min-w-0 flex-1">
              <span className="block truncate t-body">{item.title}</span>
              <span className="block text-xs text-muted-foreground">{item.detail}</span>
            </span>
            <time className="t-caption text-faint" title={new Date(item.at).toLocaleString()}>{new Date(item.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
            {item.at > settings.seen && <small className="font-medium text-foreground">New</small>}
          </ItemLink>
        </DropdownMenuItem>)}
      <DropdownMenuSeparator />
      <DropdownMenuItem asChild><ItemLink href={sample ? "#/settings" : "/settings/preferences"}><Options />Notification preferences</ItemLink></DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}
