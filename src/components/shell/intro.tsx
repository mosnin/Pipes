"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CheckCircle } from "@/components/ui/check-circle";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Rocket } from "@/components/ui/icon";
import { ProgressRing } from "@/components/ui/shader-banner";
import { INTROS, useOnboarding } from "@/lib/onboarding";

function Points({ items }: { items: string[] }) {
  return <ul className="space-y-3">
    {items.map((item) => <li key={item} className="flex items-start gap-3">
      <CheckCircle done />
      <span>{item}</span>
    </li>)}
  </ul>;
}

export function IntroCard() {
  const { intro, dismiss, accept } = useOnboarding();
  const detail = intro ? INTROS[intro] : null;
  return <Dialog open={!!detail} onOpenChange={(open) => { if (!open) dismiss(); }}>
    <DialogContent size="confirm" className="max-w-md">
      {detail && <>
        <DialogHeader>
          <DialogTitle>{detail.title}</DialogTitle>
          <DialogDescription>{detail.body}</DialogDescription>
        </DialogHeader>
        <DialogBody><Points items={detail.points} /></DialogBody>
        <DialogFooter><Button onClick={accept} autoFocus>{detail.cta}</Button></DialogFooter>
      </>}
    </DialogContent>
  </Dialog>;
}

export function CelebrationCard({ workspaceLabel }: { workspaceLabel: string }) {
  const { celebrate, closeCelebration, steps } = useOnboarding();
  return <Dialog open={celebrate} onOpenChange={(open) => { if (!open) closeCelebration(); }}>
    <DialogContent size="confirm" showClose={false} className="max-w-md">
      <DialogHeader>
        <DialogTitle>Setup complete</DialogTitle>
        <DialogDescription>Here’s what you set up in {workspaceLabel}.</DialogDescription>
      </DialogHeader>
      <DialogBody><Points items={steps.map((s) => s.doneLabel)} /></DialogBody>
      <DialogFooter>
        <Button variant="secondary" onClick={closeCelebration}>Close</Button>
        <Button asChild><Link href="/runs" onClick={closeCelebration}>See your runs</Link></Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

export function GetStartedRow({ rowClassName }: { rowClassName: (active: boolean) => string }) {
  const { steps, doneCount, complete, loaded } = useOnboarding();
  const [open, setOpen] = useState(false);
  if (!loaded || complete) return null;
  return <DropdownMenu open={open} onOpenChange={setOpen}>
    <DropdownMenuTrigger asChild>
      <button type="button" className={rowClassName(open)}>
        <Rocket className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">Get started</span>
        <ProgressRing value={doneCount} total={steps.length} />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent side="right" align="end" collisionPadding={12} className="w-64" aria-label="Getting started">
      <DropdownMenuLabel>Getting started · {doneCount} of {steps.length}</DropdownMenuLabel>
      {steps.map((step) => <DropdownMenuItem key={step.id} asChild>
        <Link href={step.href}><CheckCircle done={step.done} className="size-4" />{step.label}</Link>
      </DropdownMenuItem>)}
      <DropdownMenuSeparator />
      <DropdownMenuItem asChild><Link href="/onboarding">Open the setup guide</Link></DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}
