import type {Report,Version} from "../records";
import type {StressEvidence} from "./assess";

/** A stress-reviewed change has a precommitted confirmation. A later
 * scheduling search may inform another draft but cannot replace this test. */
export function registerRetest(proof:StressEvidence,source:Report):StressEvidence {
  const {trials,seed,objective}=source.report;
  return {...proof,retest:{trials,seed:(seed+0x9e3779b9)>>>0,objective}};
}

export function assignedReport(version:Version,entry:Report){
  const scope=version.stress;
  const check=scope?.retest;
  const {seed,trials,objective,history}=entry.report;
  return !scope || !check || (version.id===entry.version && version.parent===scope.source &&
    entry.id!==scope.report && seed===check.seed && trials===check.trials &&
    objective===check.objective && history.length===1);
}

export function checkRetest(version:Version,entry:Report,proof:StressEvidence){
  const range=version.stress;
  if(!range?.retest)return;
  if(!assignedReport(version,entry)||proof.source!==version.id||proof.report!==entry.id||
    proof.expected===range.expected||range.paths!==proof.paths||range.trials!==proof.trials||
    version.plan.policy.target!==range.target||proof.target!==range.target||
    range.comparisons!==proof.comparisons||range.shift!==proof.shift||range.mix.some((v,i)=>v!==proof.mix[i]))
    return "Review the assigned confirmation for this draft and operating range.";
  if(entry.report.verdict!=="review"||entry.report.regressions||proof.verdict!=="unchanged"||
    proof.current.supported!==range.paths||proof.current.least<range.target||proof.losses)
    return "The draft missed its assigned confirmation. Inspect the limiting path before proposing another change.";
}
