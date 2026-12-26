"use client";

import { useState } from "react";
import type { Version } from "@/domain/cloud/records";
import { SHADOW_LIMIT } from "@/domain/cloud/shadow";
import { Action, CloudLink, cost, Facts, Loading, Notice, Quiet, Refresh, Section, short } from "./ui";
import { useCloud, useRecord } from "./data";

export function ShadowReview({ version }: { version: Version }) {
  const result = useRecord("shadow", version.id);
  const { guest, sampleInvoices, exampleShadow } = useCloud();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sample = async () => {
    setBusy(true);
    try { await exampleShadow?.(version.id); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const r = result.data;
  return <Section title="Compare parent decisions" actions={<>
    {exampleShadow && sampleInvoices && version.parent === sampleInvoices && (
      <Action onClick={sample} disabled={busy}>Simulate 10 parent projects</Action>
    )}
    <Refresh run={() => void result.mutate()} />
  </>}>
    {error && <Notice>{error}</Notice>}
    {!r ? <Loading retry={result.mutate} error={result.error} /> : <>
      <Quiet>Apply this rule to the latest {SHADOW_LIMIT} closed projects on the{" "}
        <CloudLink className="ref" href={"/systems?version=" + r.parent}>parent version</CloudLink>.
        {" "}This check excludes test cases, makes no model calls and leaves projects unchanged.
        {guest && " These are simulated projects."}</Quiet>
      {r.compared > 0 ? <>
        <div className="cloud-pad">
          <Facts values={[
            ["Same route", r.same + " / " + r.compared], ["Changed route", r.changed], ["Would stop", r.stopped],
            ["Affected accepted projects", r.accepted], ["Original decision cost", cost(r.costMicros)],
            ["Original decision tokens", r.tokens ?? "Unmetered"]
          ]} />
        </div>
        {r.exceptions.length > 0 && <div className="cloud-table"><table aria-label="Decisions to review">
          <thead><tr><th>Project</th><th>Agent</th><th>Rule</th></tr></thead>
          <tbody>{r.exceptions.map((item) => <tr key={item.project}>
            <td><CloudLink href={"/projects/" + item.project} className="ref">{short(item.project)}</CloudLink>
              {item.accepted && <small className="summary">Accepted</small>}</td>
            <td>{item.observed}</td><td>{item.proposed ?? "Stop · " + item.error?.replaceAll("_", " ")}</td>
          </tr>)}</tbody>
        </table></div>}
        <Quiet>{r.exceptions.length ? "Review every changed or blocked route before switching. " : "Agreement alone cannot confirm correctness. "}
          {r.newer} of {r.compared} started after this version was created.
          {r.skipped > 0 && " Skipped " + r.skipped + " without a comparable decision."}
          {r.more && " Older projects are outside this window."} Use fresh labeled cases to check the rule.</Quiet>
      </> : <Quiet>{r.scanned ? "No comparable entry decisions in this window." : "There are no closed projects on the parent yet."}</Quiet>}
    </>}
  </Section>;
}
