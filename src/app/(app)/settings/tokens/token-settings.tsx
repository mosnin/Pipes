"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AGENT_CAPABILITIES } from "@/lib/protocol/capabilities";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Card, CardFooter } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { RelativeTime } from "@/components/ledger/relative-time";
import { SettingsSection, SettingsShell } from "@/components/settings/SettingsShell";
import type { AssignmentBook } from "../../../../../integrations/fabric1/assignment.mjs";
import { FleetPlanner } from "@/components/settings/fleet/FleetPlanner";
import { AccessPlanner } from "@/components/settings/AccessPlanner";
import { validDesignGrant, type ToolAccess } from "@/lib/protocol/access";
import { readGrants } from "@/components/settings/grant-list";
import { apiErrorMessage } from "@/components/shell/api-error";
import { PlanNote } from "@/components/shell/plan-note";
import { useBillingStatus } from "@/components/shell/use-billing-status";
import { Select } from "@/components/ui/select";
import { durations, grantStatus, reviewDue } from "@/domain/permissions/grants";
import { TokenReview, type GrantRow } from "@/components/settings/TokenReview";
import { Group, GroupList, GroupRow, GroupSkeleton, MetaPill, useGroupState } from "@/components/ui/group-list";

function useTokenList(hideCredential: () => void) {
  const [tokens, setTokens] = useState<GrantRow[]>([]);
  const [selected, setSelected] = useState<{ id: string; revision: number }>();
  const pending = useRef<AbortController | null>(null);
  const [now, setNow] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    const reply = await readGrants(request.signal);
    const data = await reply?.json().catch(() => null);
    if (request.signal.aborted) return;
    pending.current = null;
    setNow(Date.now());
    setLoaded(true);
    if (!reply?.ok || !data?.ok || !Array.isArray(data.data)) {
      if (reply?.status === 401 || reply?.status === 403) hideCredential();
      setSelected(undefined);
      setTokens([]);
      setLoadError(apiErrorMessage(data, "Could not load API tokens."));
      return;
    }
    const fresh:GrantRow[]=data.data;
    setTokens(fresh);
    setLoadError("");
    return fresh;
  }, [hideCredential]);
  useEffect(() => {
    void load();
    const tick = window.setInterval(() => setNow(Date.now()), 30_000);
    window.addEventListener("focus", load);
    return () => {
      pending.current?.abort();
      window.clearInterval(tick);
      window.removeEventListener("focus", load);
    };
  }, [load]);
  const inspect = useCallback(async (token: GrantRow) => {
    // Bind the decision to the record displayed on open. The table might
    // still show the revision from before our own most recent update.
    const rows=await load();
    const fresh=rows?.find(row=>row.id===token.id);
    if(fresh)setSelected({id:fresh.id,revision:fresh.revision??0});
  }, [load]);
  return { tokens, selected, setSelected, inspect, now, load, loadError, loaded };
}

export default function TokensSettingsPage({catalog,book,initialFleet=false}:{catalog:ToolAccess[];book:AssignmentBook;initialFleet?:boolean}) {
  const [fleet,setFleet] = useState<boolean | undefined>(initialFleet || undefined);
  const fieldId = useId();
  const [query, setQuery] = useState("");
  const [dueOnly, setDueOnly] = useState(false);
  const [period, setPeriod] = useState("30");
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("CI Bot");
  const [capabilities, setCapabilities] = useState<string[]>(["systems:read", "schema:read"]);
  const [mcpTools, setTools] = useState<string[]>();
  const [secret, setSecret] = useState<string | null>(null);
  const [authHeader, setAuthHeader] = useState<string | null>(null);
  const hideCredential = useCallback(() => { setSecret(null); setAuthHeader(null); }, []);
  const { tokens, selected, setSelected, inspect, now, load, loadError, loaded } = useTokenList(hideCredential);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const billing = useBillingStatus();
  const canCreate = billing ? billing.entitlements.apiMcpAccess : true;
  const groups = useGroupState("tokens");

  const current = tokens.find((t) => t.id === selected?.id);
  const due = (t: GrantRow) => ["active", "paused"].includes(grantStatus(t, now)) && reviewDue(t, now);
  const matches = tokens.filter((t) => !dueOnly || due(t)).filter((t) =>
    [t.name, t.id, t.systemId, t.createdByUserId, t.creatorName, ...t.capabilities, ...t.mcp?.tools??[]].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const show = !loadError && !secret && (showForm || (loaded && tokens.length === 0));

  const valid = canCreate && !!name.trim() && capabilities.length > 0 && (!mcpTools || mcpTools.length > 0) && validDesignGrant(capabilities);
  const create = async () => {
    if (busy || !valid) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/settings/tokens", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, capabilities, mcpTools, expiresInDays: period === "none" ? undefined : Number(period) }) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setBusy(false);
    if (data?.ok) {
      setShowForm(false);
      setSecret(data.data.secret);
      setAuthHeader(data.data.authHeaderExample);
    } else {
      setError(apiErrorMessage(data, "The token could not be created."));
    }
    await load();
  };

  return (
    <SettingsShell
      title="API tokens"
      description="Review local REST and MCP clients. Manage organization agents in Admetos Govern."
      actions={<>
        <Button variant="secondary" aria-pressed={!!fleet} onClick={() => setFleet(!fleet)}>Fleet roles</Button>
        {!fleet && loaded && !loadError && tokens.length > 0 ? <Button variant={show ? "ghost" : "primary"} onClick={() => { setShowForm(!show); setSecret(null); setAuthHeader(null); }}>
        {show ? "Cancel" : "New token"}
      </Button> : undefined}
      </>}
    >
      {loadError && <Banner role="critical" title={loadError}><Button onClick={() => void load()}>Retry</Button></Banner>}
      {secret ? (
        <Banner role="caution" title="Copy this token now. It is shown once.">
          <div className="mt-1 flex flex-col gap-1.5">
            <code className="t-mono-hash block break-all text-ink">{secret}</code>
            {authHeader ? (
              <span>
                Send it as <code className="t-mono-hash break-all text-ink">{authHeader}</code>
              </span>
            ) : null}
            <div><Button size="xs" onClick={() => { setSecret(null); setAuthHeader(null); }}>Hide token</Button></div>
          </div>
        </Banner>
      ) : null}

      {fleet !== undefined && <div hidden={!fleet} className="min-w-0">
        <FleetPlanner book={book} apply={canCreate && loaded && !busy && !loadError && !secret ? (plan,roleName) => {
          setCapabilities(plan.capabilities);
          setTools(plan.mcpTools);
          setName(roleName);
          setShowForm(true);
          setError(null);
          setFleet(false);
        } : undefined} />
      </div>}
      {!fleet && show && <SettingsSection title="New token">
        {!canCreate ? (
          <PlanNote title="API tokens are on the Pro plan" className="mb-3">
            {billing ? `This workspace is on the ${billing.plan} plan. REST and MCP access start on Pro.` : null}
          </PlanNote>
        ) : null}
        <Card>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void create();
            }}
          >
            <div className="flex flex-col gap-5 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor={`${fieldId}-name`} hint="Name it after the client that will use it." className="max-w-90">
                <Input id={`${fieldId}-name`} required maxLength={128} value={name} onChange={(e) => setName(e.target.value)} placeholder="Token name" />
              </Field>
              <Field label="Expiration" htmlFor={`${fieldId}-period`} hint="After this date, issue a new token.">
                <Select aria-label="Expiration" id={`${fieldId}-period`} value={period} onValueChange={setPeriod}
                  options={[...durations.map((d) => ({ value: String(d), label: d === 1 ? "1 day" : d + " days" })), { value: "none", label: "No expiration" }]} />
              </Field>
              </div>
              <AccessPlanner book={book} catalog={catalog} capabilities={capabilities} change={setCapabilities} tools={mcpTools} limit={setTools} />
            </div>
            {error ? (
              <div role="alert" className="px-4 pb-4">
                <Banner role="critical" title="The token wasn't created">
                  {error}
                </Banner>
              </div>
            ) : null}
            <CardFooter inset>
              <span className="t-caption tabular text-ink-3">
                {mcpTools ? mcpTools.length+" MCP tools · REST blocked" : capabilities.length+" of "+AGENT_CAPABILITIES.length+" capabilities"}
              </span>
              <Button type="submit" variant="primary" size="sm" disabled={!valid} loading={busy}>
                Create token
              </Button>
            </CardFooter>
          </form>
        </Card>
      </SettingsSection>}
      {tokens.length > 0 && <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-36 flex-1"><Input density="compact" aria-label="Filter tokens" autoComplete="off" placeholder="Filter by name, owner or capability" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
        <Button size="sm" aria-pressed={dueOnly} variant={dueOnly ? "primary" : "secondary"} onClick={() => setDueOnly(!dueOnly)}>
          Review due · {tokens.filter(due).length}
        </Button>
      </div>}
      {current && <TokenReview book={book} catalog={catalog} key={current.id + "-" + current.revision} token={current} now={now}
        stale={(current.revision ?? 0) !== selected?.revision} close={() => setSelected(undefined)} refresh={load} />}
      {loadError ? null : loaded && tokens.length > 0 && !matches.length ? (
        <p className="t-body text-ink-3">No tokens match these filters.</p>
      ) : loaded && tokens.length === 0 ? (
        <EmptyState art="pins" title="No tokens yet" body="Create a token when you are ready to connect a REST or MCP client." />
      ) : (
        <GroupList state={groups} hiddenLabels={{ active: "Active", paused: "Paused", inactive: "Inactive", expired: "Expired", revoked: "Revoked" }} bleed aria-label="Tokens">
          {!loaded ? (
            <GroupSkeleton rows={2} />
          ) : (
            ["active", "paused", "inactive", "expired", "revoked"].map((id) => ({
              id, title: id[0].toUpperCase() + id.slice(1), rows: matches.filter((t) => grantStatus(t, now) === id)
            })).map((g) => (
              <Group key={g.id} id={g.id} title={g.title} count={g.rows.length} state={groups}>
                {g.rows.map((t) => {
                  const caps: string[] = t.capabilities ?? [];
                  const calls = t.usageCount;
                  return (
                    <GroupRow
                      key={t.id}
                      title={t.name}
                      muted={g.id !== "active" && g.id !== "paused"}
                      onClick={() => void inspect(t)}
                      label={"Review " + t.name}
                      meta={
                        <>
                          <span title={caps.join(", ")} className="inline-flex">
                            <MetaPill>{t.mcp ? t.mcp.tools.length+" MCP tools" : caps.length === 1 ? caps[0] : `${caps.length} capabilities`}</MetaPill>
                          </span>
                          {due(t) ? <MetaPill tone="warn">Review due</MetaPill> :
                            <MetaPill>{calls == null ? "Calls unavailable" : `${calls.toLocaleString("en-US")} recent ${calls === 1 ? "call" : "calls"}`}</MetaPill>}
                          <span className="t-mono-hash min-w-0 truncate text-faint max-md:hidden">{t.id}</span>
                        </>
                      }
                      right={
                        <>
                          {t.lastUsedAt ? <RelativeTime at={Date.parse(t.lastUsedAt)} className="max-sm:hidden" /> : <span className="t-caption text-faint max-sm:hidden">Never used</span>}
                          <Button size="xs" variant="ghost" onClick={() => void inspect(t)}>Details</Button>
                        </>
                      }
                    />
                  );
                })}
              </Group>
            ))
          )}
        </GroupList>
      )}
    </SettingsShell>
  );
}
