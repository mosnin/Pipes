"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SweepClaims } from "@/components/admin/sweep-claims";
import { DocumentRecovery } from "@/components/admin/document-recovery";
import { InstallationReview } from "@/components/admin/installation-review";
import { workspaceHeaders } from "@/lib/workspace-request";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { GroupedList, GroupedRow } from "@/components/ui/grouped-list";
import { Input } from "@/components/ui/input";
import { Toolbar } from "@/components/ui/page-header";
import { StatCell, StatStrip } from "@/components/data/stat-strip";
import { StatusPill, type SignalRole } from "@/components/ledger/status";
import { SettingsSection, SettingsShell } from "@/components/settings/SettingsShell";
import { FactList, sentenceCase } from "@/components/settings/fact-list";
import { RecordTable } from "@/components/settings/record-table";
import { OperatorGate } from "@/components/admin/operator-gate";
import { apiErrorMessage } from "@/components/shell/api-error";

const FLOW_ROLE: Record<string, SignalRole> = { pass: "positive", passed: "positive", ready: "positive", review: "caution", fail: "critical", failed: "critical", blocked: "critical" };

export default function AdminReleasePage() {
  const [since, setSince] = useState("");
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState("");

  const [denied, setDenied] = useState(false);
  const [pending, setPending] = useState(true);
  const request = useRef<AbortController | null>(null);
  const load = useCallback(async (from = "") => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError("");
    const q = new URLSearchParams();
    if (from) q.set("since", from);
    try {
      const res = await fetch(`/api/admin/release?${q.toString()}`, {
        cache: "no-store", signal: controller.signal, headers: workspaceHeaders()
      });
      const body = await res.json();
      if (controller.signal.aborted) return;
      setDenied(res.status === 401 || res.status === 403);
      if (!body.ok) {
        setData(null);
        setError(apiErrorMessage(body, "The release review could not be loaded."));
        return;
      }
      setData(body.data);
    } catch {
      if (controller.signal.aborted) return;
      setDenied(false);
      setData(null);
      setError("Fabric1 could not load the checks. Refresh to try again.");
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => request.current?.abort();
  }, [load]);

  const env = data?.environment;

  return (
    <SettingsShell title="Release review" description="Check this installation and review customer activity before a rollout.">
      <Toolbar>
        <div className="min-w-[200px] flex-1 sm:max-w-[320px]">
          <Input aria-label="Since" value={since} onChange={(e) => setSince(e.target.value)} placeholder="Since, ISO timestamp" />
        </div>
        <Button variant="secondary" size="sm" disabled={pending} onClick={() => void load(since)}>
          {pending ? "Checking…" : "Refresh"}
        </Button>
      </Toolbar>

      {error && (denied ? <OperatorGate error={error} /> : <Banner role="caution" title={error} />)}

      {!data ? null : (
        <>
          {env.configurationWarning ? (
            <Banner role="caution" title="Runtime warning">
              {env.configurationWarning}
            </Banner>
          ) : null}

          <SettingsSection title="Environment">
            <Card>
              <FactList
                facts={[
                  { label: "Runtime mode", value: <span className="t-mono-hash">{env.runtimeMode}</span> },
                  { label: "Plan", value: `${env.plan} · billing ${env.billingStatus}` }
                ]}
              />
            </Card>
          </SettingsSection>

          {data.deployment && data.installation && (
            <InstallationReview deployment={data.deployment} installation={data.installation} checkedAt={data.checkedAt} />
          )}

          <SettingsSection title="Signup and activation">
            <StatStrip>
              <StatCell label="Signups started" value={data.summaries.signupActivation.signupStarted} />
              <StatCell label="Onboarding completed" value={data.summaries.signupActivation.onboardingCompleted} />
              <StatCell label="Activated" value={data.summaries.signupActivation.activationAchieved} />
              <StatCell label="Invites accepted" value={data.summaries.inviteAndBilling.inviteAccepted} />
            </StatStrip>
          </SettingsSection>

          <SettingsSection title="Reliability">
            <StatStrip>
              <StatCell label="Protocol failures" value={data.summaries.protocolErrors.length} />
              <StatCell label="Editor crash boundaries" value={data.summaries.editorReliability.editorCrashBoundary} />
              <StatCell label="Autosave failures" value={data.summaries.editorReliability.autosaveFailure} />
              <StatCell label="Billing failures" value={data.summaries.inviteAndBilling.billingFailures} />
            </StatStrip>
          </SettingsSection>

          {data.storageRecovery && <DocumentRecovery report={data.storageRecovery} />}
          {data.sweepClaims && <SweepClaims report={data.sweepClaims} />}

          <SettingsSection title="Critical flows">
            <RecordTable
              noun="flow"
              columns={[{ label: "Flow" }, { label: "Route" }, { label: "Status", className: "w-[112px]" }]}
              rows={data.checklist.criticalFlows.map((item: any) => ({
                key: item.key,
                cells: [
                  <span key="k">{sentenceCase(item.key)}</span>,
                  <span key="r" className="t-mono-hash text-ink-2">{item.route}</span>,
                  <StatusPill key="s" role={FLOW_ROLE[item.status] ?? "neutral"}>{sentenceCase(item.status)}</StatusPill>
                ]
              }))}
              empty={<EmptyState title="No critical flows listed" className="py-8" />}
            />
          </SettingsSection>

          <SettingsSection title="Failure groups">
            <RecordTable
              noun="group"
              footer={false}
              columns={[{ label: "Group" }, { label: "Count", numeric: true, className: "w-[96px]" }, { label: "Example signals" }]}
              rows={data.summaries.failures.map((item: any) => ({
                key: item.key,
                cells: [
                  item.label,
                  String(item.count),
                  (item.examples ?? []).length ? <span key="e" className="t-mono-hash block whitespace-normal text-ink-2">{item.examples.join(", ")}</span> : null
                ]
              }))}
              empty={<EmptyState title="No failure groups" className="py-8" />}
            />
          </SettingsSection>

          <SettingsSection title="Launch links">
            <GroupedList empty="No launch links">
              {data.links.map((link: any) => (
                <GroupedRow key={link.href} href={link.href} title={link.label} trailing={<span className="t-mono-hash text-ink-3">{link.href}</span>} />
              ))}
            </GroupedList>
          </SettingsSection>
        </>
      )}
    </SettingsShell>
  );
}
