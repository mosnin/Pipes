"use client";

import { useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import type { Related } from "@/domain/cloud/connected";
import type { DirectoryStatus } from "@/domain/cloud/sharing";
import { OBJECT_URN_PATTERN } from "@/lib/admetos/events-contract";
import { callApi } from "@/components/runs/run-format";
import { isCloudKey } from "@/components/shell/activity";
import { Input } from "@/components/ui/input";
import { Action, CloudLink, InputGroup, Loading, Notice, Quiet, Section, State, time } from "./ui";

function Copy({ value, label }: { value: string; label: string }) {
  const [result, setResult] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setResult("Copied");
    } catch { setResult("Select the reference to copy"); }
  };
  return <div className="cloud-bar">
    <div className="min-w-0 flex-1"><small>{label}</small><code className="block select-all">{value}</code></div>
    <Action onClick={copy} aria-label={"Copy " + label}>{result || "Copy"}</Action>
  </div>;
}

export function OrganizationLinks({ focus }: { focus: string }) {
  const [load, setLoad] = useState(false);
  const { data, error, mutate, isValidating } = useSWR<Related>(load ? "/api/cloud/related?focus=" + encodeURIComponent(focus) : null,
    { shouldRetryOnError: false, revalidateOnFocus: false, dedupingInterval: 5000 });
  return <Section title="Admetos graph" actions={<Action disabled={isValidating} onClick={() => load ? void mutate() : setLoad(true)}>
    {isValidating ? "Checking…" : load ? "Refresh links" : "Check links"}</Action>}>
    {focus.startsWith("project:") && <div className="cloud-bar">
      <CloudLink className="ref" href={"/projects/" + focus.slice(8) + "?sharing=1"}>Project sharing and receipts</CloudLink>
    </div>}
    {!load ? <Quiet>Find related work in other apps connected to this organization.</Quiet> :
      error || data?.state === "unavailable" ? <Quiet>Couldn’t read organization links. Check the installation and Events read grant.</Quiet> :
      !data ? <Quiet>Loading links…</Quiet> :
      data.state === "off" ? <Quiet>Connect this workspace to Admetos Events to check cross-app links.</Quiet> :
      <>
        <Copy key={data.root} value={data.root} label="Object reference" />
        {!data.items.length && <Quiet>No shared records from other apps within two links.</Quiet>}
        {data.items.map((r) => <Copy key={r.urn} value={r.urn}
          label={r.app + " / " + (r.direction === "in" ? "incoming" : "outgoing") + " / " + r.relation.replaceAll("_", " ") + " / " + r.distance + (r.distance === 1 ? " link" : " links")} />)}
        {data.more && <Quiet>Showing a bounded subset. Open the source app for more.</Quiet>}
      </>}
  </Section>;
}

export function ProjectSharing({ project, slot }: { project: string; slot: number }) {
  const { mutate: refresh } = useSWRConfig();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [related, setRelated] = useState("");
  const [confirm, setConfirm] = useState<"share" | "remove" | "retry">();
  const url = "/api/cloud/directory?project=" + project;
  const { data, error: loadError, mutate } = useSWR<DirectoryStatus>(url, {
    refreshInterval: (v) => !v?.paused && v?.counts?.pending ? 5000 : 0, shouldRetryOnError: false
  });
  if (!data) return <Loading error={loadError} retry={mutate} />;
  const { enabled, counts, available, paused, manage, revision, projectRevision, slots } = data;
  const input = related.trim();
  const valid = !input || (OBJECT_URN_PATTERN.test(input) && !input.startsWith("urn:admetos:pipes:"));
  const removing = !enabled && !!(counts.pending + counts.failed);
  const status = paused ? "Paused" : counts.failed ? "Delivery failed" : removing ? "Withdrawing" : enabled ?
    counts.pending ? "Updating" : "Shared" : revision >= 0 ? "Withdrawn" : "Off";
  const update = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await callApi(url, { method: "PUT", body: {
      revision, projectRevision, enabled: confirm === "share", ...(confirm === "share" && input ? { related: input } : {}),
      ...(confirm === "retry" ? { retryRemoval: true } : {})
    } });
    if (!result.ok) setError(result.message);
    else setRelated("");
    setConfirm(undefined);
    setBusy(false);
    void mutate();
    void refresh(isCloudKey);
  };
  return <Section title="Admetos task sharing" actions={<State value={status.toLowerCase()} label={status} />}>
    <div className="cloud-pad cloud-form">
      <p>Share numbered task states and dependency links with this Admetos organization. Task names, instructions, results and worker identities stay in Fabric1.</p>
      {revision >= 0 && <div>
        <strong>{enabled ? "Current cards" : "Removal receipts"} · {counts.sent} / {counts.total}</strong>
        <div className="quiet">{counts.pending} pending · {counts.failed} failed{data.changedAt && " · Requested " + time(data.changedAt)}</div>
      </div>}
      {paused && <p className="quiet">Updates are on hold. Check the administrator’s membership and event service. An active administrator can withdraw the grant.</p>}
      {!enabled && !available && <p className="quiet">{manage ? "Connect the workspace and Admetos Events to enable sharing." : "An administrator manages task sharing."}</p>}
      <Notice>{error}</Notice>
      {manage && (confirm ? <>
        {confirm === "share" ? <>
          <InputGroup label="Related record in another app (optional)" description="Only a record already visible in your organization can be linked.">
            <Input density="compact" placeholder="urn:admetos:orbit:project:…" maxLength={256} value={related}
              onChange={(event) => setRelated(event.target.value)} aria-invalid={!valid} />
          </InputGroup>
          {!valid && <Notice>Enter an Admetos reference from another app.</Notice>}
          <p className="quiet">This sends {data.taskCards + Number(!!input && valid)} initial cards and future state updates to the shared graph. Authorized apps may receive them.</p>
        </> : <p className="quiet">Request removal of these cards and links. Previously delivered events may remain in logs or subscriber records. The project and its ordinary activity continue.</p>}
        <div className="cloud-actions"><Action disabled={busy} onClick={() => setConfirm(undefined)}>Cancel</Action>
          <Action primary={confirm === "share"} danger={confirm !== "share"} onClick={update} disabled={busy || (confirm === "share" && !valid)}>
            {busy ? "Saving…" : confirm === "share" ? "Confirm sharing" : confirm === "retry" ? "Confirm retry" : "Confirm withdrawal"}
          </Action></div>
      </> : <div className="cloud-actions">
        {enabled ? <Action onClick={() => setConfirm("remove")}>Withdraw task graph</Action> :
          removing && counts.failed > 0 ? <Action onClick={() => setConfirm("retry")}>Retry removal</Action> :
          available && !removing && <Action onClick={() => setConfirm("share")}>Share task graph</Action>}
        <Action onClick={() => void mutate()}>Refresh status</Action>
        <CloudLink className="ref" href={"/map?focus=project:" + project}>Graph of work</CloudLink>
      </div>)}
    </div>
    <Copy value={data.project} label="Project reference" />
    {slots[slot] && <Copy key={slots[slot]} value={slots[slot]} label={"Task " + (slot + 1) + " reference"} />}
  </Section>;
}
