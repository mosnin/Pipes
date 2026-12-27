"use client";

import type { Version } from "@/domain/cloud/records";
import type { Overview } from "@/domain/cloud/overview";
import { shortRule } from "./field-rule";
import { useRecord } from "./data";
import { CloudLink, cost } from "./ui";

export function CutoffSource({version,data}:{version:Version;data:Overview}) {
  const cut=version.cutoff!;
  const latest=data.benchmarks.find(b=>b.version===version.id && b.retestOf===cut.benchmark);
  const {data:result,error}=useRecord("benchmark",latest?.id);
  const paired=result?.comparison;
  const signal=result?.review?.signal;
  const message=error?"Could not load the comparison." : !latest?"Compare with the parent on new inputs before publishing." :
    !result?"Checking comparison…" : signal==="overlap"?"Repeated inputs. Check on new cases." :
    signal==="hold"?"Hold for review. Inspect losses and failed projects." :
    signal==="improved"?"Gains on new inputs. Check cost and coverage." :
    signal==="inconclusive"?"Inconclusive. Check more cases." : "Comparison in progress.";
  return <div className="grid gap-2" aria-label="Review rule evidence">
    <h3>Review rule</h3>
    <p><code>{shortRule({...cut,value:cut.from})} → {cut.value}</code></p>
    <p className="quiet">Replay of {cut.cases} cases · {cut.gains} gained, {cut.losses} lost. Saved {cost(cut.savedMicros)}.{" "}
      <CloudLink className="ref" href={"/evaluations?benchmark="+cut.benchmark+"&view=cutoffs"}>Source answer test</CloudLink></p>
    <p className={signal==="hold" || signal==="overlap" ? "iteration-hold" : "quiet"}>{message}</p>
    {latest && <CloudLink className="ref" href={"/evaluations?benchmark="+latest.id}>
      Latest comparison{paired?" · "+paired.gains+" gained, "+paired.losses+" lost":""}
    </CloudLink>}
  </div>;
}
