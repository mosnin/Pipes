"use client";

import { SurfaceButton } from "@/components/ui/button";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { Mark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogTitle, DialogBody, DialogContent, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { Add, Checkmark, ChevronUpDown, Options, People, Route } from "@/components/ui/icon";
import { useShell } from "./preferences";
import { workspaceHeaders } from "@/lib/workspace-request";

type Choices = {
  current: string;
  picker?: string;
  local: boolean;
  workspaces: { id: string; name: string; role: string }[];
};

async function request(body?: object): Promise<Choices> {
  const res = await fetch("/api/workspaces", { cache: "no-store", method: body ? "POST" : "GET",
    headers: { ...workspaceHeaders(), "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? "Could not load workspaces.");
  return json;
}

export function WorkspaceMenu({ name, plan, rail }: { name: string; plan: string; rail?: boolean }) {
  const { role, workspaceId } = useShell();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const { data, error, mutate } = useSWR(open ? "/api/workspaces" : null, () => request());
  const change = async (body: object) => {
    setBusy(true);
    setMessage("");
    try {
      await request(body);
      // Discard router and SWR caches, even when both workspaces contain a workflow with the same name.
      window.location.replace("/dashboard");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Try again.");
      setBusy(false);
    }
  };
  return <>
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <SurfaceButton type="button" surface="workspace" aria-label={"Switch workspace, " + name} title={name}>
          <Mark size={21} />
          {!rail && <><span className="min-w-0 truncate">{name}</span><ChevronUpDown className="size-3.5 shrink-0" /></>}
        </SurfaceButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side={rail ? "right" : "bottom"} className="w-66.5" outline>
        <DropdownMenuLabel>Fabric1 workspaces</DropdownMenuLabel>
        {(data?.workspaces ?? [{ id: workspaceId, name, role }]).map((item) => (
          <DropdownMenuItem key={item.id} multiline disabled={busy} onSelect={(event) => {
            if (item.id === workspaceId) return;
            event.preventDefault();
            void change({ workspaceId: item.id });
          }}>
            <span className="min-w-0 flex-1"><span className="block truncate">{item.name}</span>
              <span className="block text-xs text-muted-foreground">{item.role}{item.id === workspaceId && " / " + plan}</span>
            </span>
            {item.id === workspaceId && <Checkmark aria-label="Current workspace" />}
          </DropdownMenuItem>
        ))}
        {error && <DropdownMenuItem onSelect={(event) => { event.preventDefault(); void mutate(); }}>Retry loading workspaces</DropdownMenuItem>}
        {data?.picker && <DropdownMenuItem asChild><a href={data.picker}><Route />Switch in Admetos Accounts</a></DropdownMenuItem>}
        {data?.local && <DropdownMenuItem onSelect={() => { setMessage(""); setCreating(true); }}><Add />Create local workspace</DropdownMenuItem>}
        {message && <p role="alert" className="p-2 text-xs">{message}</p>}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild><Link href="/settings/collaboration"><People />Manage members</Link></DropdownMenuItem>
        <DropdownMenuItem asChild><Link href="/settings"><Options />Workspace settings</Link></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={creating} onOpenChange={setCreating}>
      <DialogContent>
        <DialogTitle>Create local workspace</DialogTitle>
        <DialogDescription>This development workspace stays on the local server. Admetos manages production workspaces.</DialogDescription>
        <form onSubmit={(e) => { e.preventDefault(); void change({ name: new FormData(e.currentTarget).get("name") }); }}>
          <DialogBody>
            <label className="grid gap-2 text-sm">Workspace name<Input name="name" maxLength={80} required autoFocus /></label>
            {message && <p role="alert" className="pt-2 text-sm">{message}</p>}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setCreating(false)}>Cancel</Button>
            <Button type="submit" loading={busy}>Create and switch</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}
