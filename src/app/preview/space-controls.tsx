"use client";

import dynamic from "next/dynamic";
import { ViewLoading } from "@/components/ui/view-loading";
import { useState } from "react";
import { useTheme } from "next-themes";
import { Mark } from "@/components/brand/logo";
import { Button, SurfaceButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AssignmentBook } from "../../../integrations/fabric1/assignment.mjs";
import type { ToolAccess } from "@/lib/protocol/access";
import { CheckRow } from "@/components/settings/check-row";
import { Add, Checkmark, ChevronUpDown, Options, Saved } from "@/components/ui/icon";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Action, CloudTitle, InputGroup, Jump, Modes, Section } from "@/components/cloud/ui";
import { useRecord } from "@/components/cloud/data";
import { activityFeed } from "@/domain/cloud/activity";
import { ActivityList } from "@/components/shell/activity";
import { defaults, type Preferences } from "@/components/shell/preferences";
import type { NavItem } from "@/components/shell/nav-config";
import { chime, useSoundsEnabled, setSoundsEnabled } from "@/lib/sounds";
import { createSample, type Seed } from "./sample";
import { newSession } from "@/components/studio/library";
import { createWorkflow } from "./workflow";

const FleetPlanner = dynamic(() => import("@/components/settings/fleet/FleetPlanner").then((m) => m.FleetPlanner), { loading: ViewLoading });
const SampleAccess = dynamic(() => import("@/components/settings/AccessPlanner").then((m) => m.SampleAccess), { loading: ViewLoading });

const maxWorkspaces = 8;
const seeds = { support: "Support team", research: "Research team", empty: "Blank workspace" } as const;
export function makeSpace(id: string, name: string, seed: Seed) {
  let data: ReturnType<typeof createSample> | undefined;
  const workflow = createWorkflow(), studio = newSession(id);
  return { id, name, seed, settings: defaults, studio, workflow, sample: () => data ??= createSample({ id, name, seed }, workflow, studio) };
}
export type Space = ReturnType<typeof makeSpace>;
type Options = { space: Space; update: (patch: Partial<Preferences>) => void };
export type Directory = Options & {
  spaces: Space[]; switchTo: (id: string) => void; add: (name: string, seed: Seed) => void; reset: () => void;
};

export function Picker({ directory: { space, spaces, switchTo }, rail, close, create }: {
  directory: Directory; rail: boolean; close: () => void; create: () => void;
}) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <SurfaceButton type="button" surface="workspace" aria-label={"Switch workspace, " + space.name} title={space.name}>
        <Mark size={21} />
        {!rail && <><span className="min-w-0 truncate">{space.name}</span><ChevronUpDown className="size-3.5 shrink-0" /></>}
      </SurfaceButton>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" side={rail ? "right" : "bottom"} className="w-66.5 max-w-[92vw]" outline>
      <DropdownMenuLabel>Sample workspaces</DropdownMenuLabel>
      {spaces.map((item) => <DropdownMenuItem key={item.id} multiline onSelect={() => {
        close();
        if (space.id !== item.id) switchTo(item.id);
      }}>
        <span className="min-w-0 flex-1">
          <span className="block truncate">{item.name}</span>
          <span className="block text-xs text-muted-foreground">{seeds[item.seed]}</span>
        </span>
        {item.id === space.id && <Checkmark aria-label="Current workspace" />}
      </DropdownMenuItem>)}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => { close(); create(); }} disabled={spaces.length >= maxWorkspaces}>
        <Add />{spaces.length >= maxWorkspaces ? "Sample limit reached" : "New workspace"}
      </DropdownMenuItem>
      <DropdownMenuItem asChild><a href="#/settings" onClick={close}><Options />Workspace settings</a></DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

export function CreateSpace({ directory, open, close }: { directory: Directory; open: boolean; close: () => void }) {
  const [name, rename] = useState("");
  const [seed, choose] = useState<Seed>("empty");
  const duplicate = directory.spaces.some((s) => s.name.toLowerCase() === name.trim().toLowerCase());
  const available = !duplicate && !!name.trim() && directory.spaces.length < maxWorkspaces;
  return <Dialog open={open} onOpenChange={(value) => { if (!value) close(); }}>
    <DialogContent>
      <DialogTitle>New sample workspace</DialogTitle>
      <DialogDescription>Workspaces in this preview are separate and last until you reload the page. Each includes the example workflow.</DialogDescription>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (available) directory.add(name.trim(), seed);
      }}>
        <DialogBody>
          <div className="cloud-form">
            <InputGroup label="Workspace name">
              <Input name="name" value={name} onChange={(e) => rename(e.target.value)} autoFocus maxLength={48} required />
            </InputGroup>
            {duplicate && <small role="alert">Choose a different name.</small>}
            <span>Starting projects</span>
            <Modes<Seed> label="Starting projects" choices={[[ "empty", "None" ], [ "support", "Support" ], [ "research", "Research" ]]}
              value={seed} onSelect={choose} />
          </div>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
          <Button type="submit" disabled={!available}>Create and switch</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

export function SampleNotifications({ space, update }: Options) {
  const [open, setOpen] = useState(false);
  const { data, error, mutate } = useRecord("overview");
  return <ActivityList sample settings={space.settings} update={update} open={open} setOpen={setOpen}
    state="Preview" error={!!error} mutate={mutate}
    data={data && activityFeed(data.projects.filter((p) => !p.trial), data.runs, data.reports, data.versions, 16)} />;
}

export function SampleSettings({ directory, create, items, catalog, access, book, fleet, assignment }: { book:AssignmentBook; fleet:boolean; assignment:boolean; directory: Directory; create: () => void; items: NavItem[]; catalog:ToolAccess[]; access:boolean }) {
  const { space, update, reset } = directory;
  const { settings } = space;
  const { theme, setTheme } = useTheme();
  const [confirm, ask] = useState(false);
  const sounds = useSoundsEnabled();
  if(fleet)return <>
    <CloudTitle title="Fleet roles" subline="Group jobs by the access they need. Compare the cost of shared and separate roles.">
      <Jump href="/settings">Settings</Jump>
      <Jump href="/settings?view=assignment">Agent access</Jump>
      <Jump href="/map?view=product&area=fleet-access">Product map</Jump>
    </CloudTitle>
    <div className="cloud-pad"><FleetPlanner book={book}/></div>
  </>;
  if(access||assignment)return <>
    <CloudTitle title="Agent access" subline="Preview a workspace grant. No token is created.">
      <Jump href="/settings">Settings</Jump>
      <Jump href="/settings?view=fleet">Fleet roles</Jump>
      <Jump href={assignment?"/map?view=product&area=assignments":"/map?view=product&area=grants"}>Product map</Jump>
    </CloudTitle>
    <Section title="Tool permissions"><SampleAccess key={String(assignment)} book={book} catalog={catalog} expanded={assignment}/></Section>
  </>;
  return <>
    <CloudTitle title="Settings" subline={space.name + " / Sample workspace"}>
      <Jump href="/settings?view=access">Agent access</Jump>
      <Jump href="/settings?view=fleet">Fleet roles</Jump>
      <Jump href="/map?view=product&area=workspace">Product map</Jump>
      {directory.spaces.length < maxWorkspaces && <Action primary onClick={create}>New workspace</Action>}
    </CloudTitle>
    <Section title="Workspaces">
      {directory.spaces.map((item) => <div key={item.id} className="sample-setting">
        <span><b>{item.name}</b><small>{seeds[item.seed]}</small></span>
        {item.id === space.id ? <small>Current</small> :
          <Action aria-label={"Switch to " + item.name} onClick={() => directory.switchTo(item.id)}>Switch</Action>}
      </div>)}
    </Section>
    <Section title="Appearance">
      <div className="sample-setting">
        <span>Theme<small>Applies to all workspaces on this device.</small></span>
        <Modes label="Theme" value={theme ?? "dark"} choices={[[ "dark", "Dark" ], [ "light", "Light" ], [ "system", "System" ]]} onSelect={setTheme} />
      </div>
      <div className="sample-setting"><span>Density</span>
        <Modes label="Density" value={settings.compact ? "compact" : "comfortable"} choices={[[ "compact", "Compact" ], [ "comfortable", "Comfortable" ]]}
          onSelect={(v) => update({ compact: v === "compact" })} />
      </div>
      <div className="sample-setting"><span>Motion</span>
        <Modes label="Motion" value={settings.motion ? "default" : "reduce"} choices={[[ "default", "Default" ], [ "reduce", "Reduce" ]]}
          onSelect={(v) => update({ motion: v === "default" })} />
      </div>
    </Section>
    <Section title="Activity">
      <div className="sample-setting"><span>Notifications<small>Important includes approvals and issues.</small></span>
        <Modes<Preferences["alerts"]> label="Notifications" value={settings.alerts}
          choices={[[ "all", "All" ], [ "important", "Important" ], [ "none", "Off" ]]} onSelect={(alerts) => update({ alerts })} />
      </div>
      <div className="sample-setting"><span>Sounds<small>For your own actions on this device.</small></span>
        <div className="cloud-actions">
          {sounds && <Action onClick={() => chime(Saved)}>Test sound</Action>}
          <Modes label="Sounds" value={sounds ? "on" : "off"} choices={[[ "on", "On" ], [ "off", "Off" ]]}
            onSelect={(v) => setSoundsEnabled(v === "on")} />
        </div>
      </div>
    </Section>
    <Section title="Sidebar" actions={<Action onClick={() => update({ hidden: [], rail: false, width: defaults.width })}>Restore sidebar</Action>}>
      <div className="sample-setting"><span>Layout<small>Drag the desktop sidebar edge to resize.</small></span>
        <Modes label="Sidebar layout" value={settings.rail ? "icons" : "expanded"} choices={[[ "expanded", "Expanded" ], [ "icons", "Icons" ]]}
          onSelect={(v) => update({ rail: v === "icons" })} />
      </div>
      <div className="sample-checks">{items.filter((item) => item.href !== "/settings").map(({ href, label }) =>
        <CheckRow label={label} key={href} checked={!settings.hidden.includes(href)}
          onToggle={() => update({ hidden: settings.hidden.includes(href) ? settings.hidden.filter((h) => h !== href) : [...settings.hidden, href] })} />)}
      </div>
    </Section>
    <Section title="Preview data">
      <div className="cloud-pad cloud-form">
        <p>Sample projects, decisions and layout changes stay in this tab until you reload. Theme and sound preferences stay on this device.</p>
        <p>Use Simulate team inside a project to try the work queue. You handle approvals. This preview makes no model calls and sends no work to Admetos.</p>
        <div className="cloud-actions"><Jump href="/projects">Projects</Jump><Jump href="/systems?new=1">New system</Jump>
          <Action danger onClick={() => ask(true)}>Reset workspace</Action></div>
      </div>
    </Section>
    <Dialog open={confirm} onOpenChange={ask}>
      <DialogContent>
        <DialogTitle>Reset {space.name}?</DialogTitle>
        <DialogDescription>Discard the changes in this sample workspace. Your other workspaces will be kept.</DialogDescription>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => ask(false)}>Cancel</Button>
          <Button type="button" variant="destructive" onClick={reset}>Reset workspace</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
