"use client";

import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { maximumCost, testable, TRIAL_LIMIT } from "@/domain/cloud/benchmark";
import { remainingTests } from "@/domain/cloud/testing";
import type { Version } from "@/domain/cloud/records";
import type { Overview } from "@/domain/cloud/overview";
import { useAction, useCloud } from "./data";
import { Action, CloudLink, cost, Facts, InputGroup, Jump, Notice, short, time } from "./ui";

export function useTestTime() {
  const [at, setAt] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setAt(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return at;
}

export function TestAccess({ version, data, edit }: { version: Version; data: Overview; edit: boolean }) {
  const at = useTestTime();
  const w = version.testing;
  if (version.state !== "testing" || !w) return null;
  const count = remainingTests(version, at);
  const recent = data.benchmarks.filter((b) => b.version === version.id).slice(0, 4);
  return <>
    <h3>Test access</h3>
    <Facts values={[
      ["Test projects", w.started + " / " + w.limit], ["Total cap", cost(w.maxCostMicros)],
      [w.expiresAt <= at ? "Expired" : "Expires", time(w.expiresAt)]
    ]} />
    <p className="quiet">{count ? "Only registered tests can start. Ordinary projects and reuse are disabled." :
      "No new tests can start. Retire this version to end the authorization before requesting another."}</p>
    {count > 0 && edit && <Jump primary href={"/evaluations?new=test&candidate=" + version.id}>
      {version.voting || version.threshold || version.cutoff ? "Compare fresh cases" : "Test answers"}
    </Jump>}
    {recent.length > 0 && <>
      <small>Recent tests on this version</small>
      {recent.map((b) => <CloudLink key={b.id} className="ref" href={"/evaluations?benchmark=" + b.id}>
        {b.name} / {short(b.id)}
      </CloudLink>)}
    </>}
  </>;
}

export function TestApproval({ version, report, cancel }: { version: Version; report: string; cancel: () => void }) {
  const [limit, setLimit] = useState("12");
  const { submit, busy, error } = useAction();
  const { go } = useCloud();
  const projects = Number(limit);
  const valid = Number.isInteger(projects) && projects > 0 && projects <= TRIAL_LIMIT && testable(version.plan);
  const grant = async () => {
    if (!valid) return;
    const result = await submit("review", {
      version: version.id, decision: "test", report, testing: { revision: version.rev, projects }
    });
    if (result) go("/evaluations?new=test&candidate=" + result.id);
  };
  return <>
    <InputGroup label="Test project limit">
      <Input type="number" density="compact" min={1} max={TRIAL_LIMIT} required value={limit} aria-label="Test project limit"
        onChange={(e) => setLimit(e.target.value)} />
    </InputGroup>
    <Facts values={[["Access", "24 hours"], ["Candidate cap", valid ? cost(projects * maximumCost(version.plan)) : "—"]]} />
    <p className="quiet">Authorized people and agents can start registered tests. The limit covers this version across tests.
      A baseline costs extra. Retiring stops new starts. Running trials continue.</p>
    <Notice>{error}</Notice>
    <div className="cloud-actions">
      <Action disabled={!!busy} onClick={cancel}>Cancel</Action>
      <Action primary disabled={!valid || !!busy} onClick={grant}>{busy ? "Saving…" : "Confirm test access"}</Action>
    </div>
  </>;
}
