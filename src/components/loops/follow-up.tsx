"use client";

import useSWR from "swr";
import { useCloud } from "@/components/cloud/data";
import {ActivationMix} from "@/components/cloud/mix/activation";
import { DeliveryResults } from "@/components/cloud/delivery";
import { CloudLink, CloudTitle, Facts, Jump, Loading, Quiet, Refresh, Section, short, State, time } from "@/components/cloud/ui";
import type { Loop, LoopVersion } from "@/domain/loops/types";
import type { FollowUp } from "@/domain/loops/follow-up";

const phases: Record<FollowUp["phase"], string> = {
  initial: "First activation. These runs can serve as a baseline for the next change.",
  untracked: "The prior version predates activation records. Its runs cannot be attributed reliably.",
  short_baseline: "Too few starts on the prior activation. Earlier activations stay separate.",
  collecting: "Collecting the first starts after the change.",
  interrupted: "The activation ended before the window filled. Newer starts stay separate.",
  pending: "The windows are full. Open runs can still change the result.",
  missing_trigger: "A previous trigger is absent. The adjusted change remains uncertain.",
  complete: "Both windows are settled. Check changes in the mix of triggers and review any exceptions."
};

export function ActivationView({ loop, versions, id }: { loop: Loop; versions: LoopVersion[]; id: string }) {
  const { actor } = useCloud();
  const home = "/loops/" + encodeURIComponent(loop.id);
  const address = (key: string) => home + "?activation=" + encodeURIComponent(key);
  const version = (key: string) => {
    const v = versions.find((v) => v.id === key);
    return v ? "Version " + v.seq : short(key);
  };
  const live = useSWR<{ followUp: FollowUp | null }>("/api" + home + "?followUp=1&activation=" + encodeURIComponent(id),
    { shouldRetryOnError: false });
  const r = live.data?.followUp;
  const title = <CloudTitle title="Activation review" subline={loop.name}>
    <Jump href={home}>Loop overview</Jump>
    <Refresh run={() => void live.mutate()} />
  </CloudTitle>;
  if (!r || live.error) return <>{title}<Loading error={live.error} retry={live.mutate} /></>;
  const { change: c, first } = r;
  return <>
    {title}
    <div className="cloud-bar">
      <div className="cloud-actions">
        <strong>{c.previous ? version(c.previous.versionId) + " → " : ""}{version(c.versionId)}</strong>
        <State value={r.current ? "active" : "closed"} />
        <small>{time(c.at)}</small>
      </div>
      <div className="cloud-actions">
        {c.previous?.activationId && <Jump href={address(c.previous.activationId)}>Previous activation</Jump>}
        {r.latest && r.latest !== id && <Jump href={address(r.latest)}>Latest activation</Jump>}
      </div>
    </div>
    <div className="cloud-split">
      <div>
        <Section title="First affected run" actions={first && <Jump primary href={"/runs/" + first.id}>Open run</Jump>}>
          {first ? <div className="cloud-bar"><div className="cloud-actions">
            <CloudLink className="ref" href={"/runs/" + first.id}>{short(first.id)}</CloudLink>
            <State value={first.corrected ? "corrected" : first.status} /><small>{first.trigger} · {time(first.startedAt)}</small>
          </div></div> : <Quiet>{r.current ? "Waiting for the first run." : "This activation ended without a run."}</Quiet>}
          <Quiet>{phases[r.phase]}</Quiet>
        </Section>
        <DeliveryResults result={r} sample={c.sample} hasHistory={Boolean(c.previous?.activationId)}
          unit="starts" dimension="Trigger" item={(key) => "/runs/" + key} />
        <ActivationMix result={r}/>
      </div>
      <aside className="cloud-panel">
        <h2>Decision</h2><p>{loop.objective}</p>
        <Facts values={[
          ["Activated by", c.by.id === actor ? "You" : short(c.by.id)], ["Activation", short(c.id)],
          ["Version", version(c.versionId)], ["Workflow pin", short(c.workflowVersionId)],
          ...(c.previous ? [["Prior pin", short(c.previous.workflowVersionId)] as [string, string]] : []),
          ["Schedule", c.schedules ? "Enabled" : "Off"],
          ["Replay gate", c.gate === "paired" ? "Paired" : c.gate === "passed" ? "Passed" : c.gate === "same_workflow" ? "Same workflow" : "Optional, unused"],
          ["Window", c.sample + " starts"], ["As of", time(r.at)]
        ]} />
        {c.replayId && <Jump href={"/systems/" + loop.systemId + "/observed?replay=" + encodeURIComponent(c.replayId)}>Open replay evidence</Jump>}
        <small>Approval applies to future starts. Each run keeps the pin and the activation that admitted it.</small>
      </aside>
    </div>
  </>;
}
