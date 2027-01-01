import type {Workload} from "./trials";

/** Fixed order in each row: normal, slow, outage. Each side is
 * [passed, deadline, budget, failure, p95 milliseconds, total µUSD].
 * No case key, task identifier, scope name, system setting text, incident
 * seed or untrusted field crosses the numeric export boundary. */
export function trialCounts(work:Workload) {
  type Side=Workload["paths"][number]["cells"][number]["current"];
  const side=(s:Side)=>[s.passed,s.failures.deadline,s.failures.budget,s.failures.failure,s.p95Ms,s.spent];
  return {
    original:work.original==="review"?1:0,
    policies:[work.current,work.proposed].map(p=>[p.parallelism,p.attempts]),
    rows:work.paths.map(p=>p.cells.map(c=>[
      c.gains,c.losses,...side(c.current),...side(c.proposed)
    ]))
  };
}
