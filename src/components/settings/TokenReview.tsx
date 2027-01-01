"use client";

import { useState } from "react";
import type { ToolAccess } from "@/lib/protocol/access";
import type { AssignmentBook } from "../../../integrations/fabric1/assignment.mjs";
import { AccessPlanner } from "./AccessPlanner";
import { AGENT_CAPABILITIES, hasCapability } from "@/lib/protocol/capabilities";
import { grantStatus, reviewDue, type GrantChange, type TokenSummary } from "@/domain/permissions/grants";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { HoldConfirm } from "@/components/micro/hold-confirm";
import { apiErrorMessage } from "@/components/shell/api-error";
import { useToast } from "@/components/ui/toast";

export type GrantRow = TokenSummary & { usageCount: number | null; creatorName?: string; reviewerName?: string };
const date = (s: string) => new Date(s).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function TokenReview({ token, now, stale, close, refresh, catalog, book }: {
  book:AssignmentBook;
  catalog: ToolAccess[];
  token: GrantRow; now: number; stale: boolean; close: () => void; refresh: () => Promise<unknown>;
}) {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const toast = useToast();
  const state = grantStatus(token, now);
  const open = !stale && (state === "active" || state === "paused");
  const effective = AGENT_CAPABILITIES.filter((cap) => hasCapability(token.capabilities, cap));
  const revision = token.revision ?? 0;
  const details = [
    ["State", state],
    ["Created", date(token.createdAt)],
    ["Creator", token.creatorName || token.createdByUserId],
    ["Scope", token.systemId ? "Workflow " + token.systemId : "Workspace"],
    ["Interface", token.mcp ? "MCP only · "+token.mcp.tools.length+" tools" : "REST and MCP"],
    ["Expires", token.expiresAt ? date(token.expiresAt) : "No expiration"],
    ["Last used", token.lastUsedAt ? date(token.lastUsedAt) : "Never"],
    ["Recent calls", token.usageCount?.toLocaleString() ?? "Unavailable"],
    ...(token.pausedAt && state === "paused" ? [["Paused", date(token.pausedAt)]] : []),
    ...(token.revokedAt ? [["Revoked", date(token.revokedAt)]] : []),
    ["Last review", token.reviewedAt ? date(token.reviewedAt) : "No review recorded"],
    ...(token.reviewedBy ? [["Reviewer", token.reviewerName || token.reviewedBy]] : []),
    ...(token.reviewDueAt && open ? [["Next review", date(token.reviewDueAt) + (reviewDue(token, now) ? " · Due" : "")]] : [])
  ];
  async function change(input: GrantChange) {
    if (busy || stale) return;
    setError("");
    setBusy(true);
    const revoke = input.action === "revoke";
    const res = await fetch("/api/settings/tokens/" + encodeURIComponent(token.id) + (revoke ? "/revoke" : ""), revoke
      ? { method: "POST" }
      : { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (!data?.ok) {
      setBusy(false);
      setError(apiErrorMessage(data, "Access could not be updated. Check the token again."));
      await refresh();
      return;
    }
    toast({ review: "Review recorded", pause: "Token paused", resume: "Token resumed", revoke: "Token revoked" }[input.action]);
    await refresh();
    close();
  }
  return <Dialog open onOpenChange={(value) => { if (!value && !busy) close(); }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Review token</DialogTitle>
        <DialogDescription><span className="break-words">{token.name}</span></DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col gap-4">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-2 t-caption">
          {details.map(([field, value]) => <div className="contents" key={field}>
            <dt className="text-ink-3">{field}</dt><dd className="break-all text-ink">{value}</dd>
          </div>)}
        </dl>
        <div>
          <h3 className="t-caption-medium text-ink">Capabilities</h3>
          <p className="mt-1 t-mono-hash break-words text-ink-2">{token.capabilities.join(" · ") || "None"}</p>
          {effective.length > token.capabilities.length && <p className="mt-2 t-caption text-ink-2">
            Including permissions granted by systems:write, this token has {effective.length} capabilities. Private memory and stored secrets require explicit grants.
          </p>}
          <p className="mt-2 t-caption text-ink-3">Calls count the latest 500 REST and MCP events across this workspace. The creator’s current role limits access.</p>
        </div>
        <details>
          <summary className="cursor-pointer t-caption-medium text-ink">Inspect tool access when active</summary>
          <div className="pt-3"><AccessPlanner book={book} catalog={catalog} capabilities={token.capabilities} workflow={token.systemId} tools={token.mcp?.tools}/></div>
        </details>
        {open && <div className="flex flex-col gap-2">
          <h3 className="t-caption-medium text-ink">Access review</h3>
          <p className="t-caption text-ink-3">Confirm the owner, scope and capabilities are still appropriate. Recording a review leaves access and expiration unchanged.</p>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <Select size="sm" aria-label="Next review" value={String(days)} onValueChange={(v) => setDays(Number(v) as 7 | 30 | 90)}
              options={[7, 30, 90].map((n) => ({ value: String(n), label: "In " + n + " days" }))} />
            <Button size="sm" disabled={busy} onClick={() => void change({ action: "review", days, revision })}>Record review</Button>
          </div>
          {token.expiresAt && Date.parse(token.expiresAt) <= now + days * 86_400_000 && <p className="t-caption text-ink-3">This token expires before the next review.</p>}
          <p className="t-caption text-ink-3">{state === "paused"
            ? "Resuming allows clients to use this token again within its existing permissions."
            : "Pausing blocks new requests. Check any work already running before reassignment."}</p>
        </div>}
        {state === "inactive" && <p className="t-caption text-ink-3">The membership that issued this token has ended. Issue a new token if needed.</p>}
        {stale && <p role="alert" className="t-caption text-ink">Another administrator changed this token. Close and reopen it before deciding.</p>}
        {error && <p role="alert" className="t-caption text-critical-text">{error}</p>}
      </DialogBody>
      <DialogFooter>
        {state !== "revoked" && !busy && !stale && <HoldConfirm size="sm" label="Revoke" confirmedLabel="Revoked"
          question={"Revoke " + token.name + "? Clients lose access permanently."}
          onConfirm={() => change({ action: "revoke" })} />}
        <Button disabled={busy} variant="ghost" onClick={close}>Done</Button>
        {open && <Button variant="primary" disabled={busy} onClick={() => void change({ action: state === "paused" ? "resume" : "pause", revision })}>
          {state === "paused" ? "Resume token" : "Pause token"}
        </Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
