"use client";

import { reviewConcerns, type ReviewOrigin } from "@/domain/cloud/study-review";
import { CloudLink, Jump, State, short } from "./ui";
import type { placementSummary } from "@/domain/cloud/records";

export function PlacementSource({ review, version }: { review: ReturnType<typeof placementSummary>; version: string }) {
  return <section aria-label="Placement evidence" className="cloud-bar">
    <div><div>{review.kind === "sensor" ? "Sensor" : "Actuator"} placement · {review.states} states</div>
      <small>Rank {review.rank} · Added cost {review.price} · Evidence review only</small></div>
    <div className="cloud-actions">
      <CloudLink className="ref" href={"/map?focus=" + encodeURIComponent("assembly:" + review.source)}>View links</CloudLink>
      <Jump href={"/studio?id=" + review.source + "&view=placement&placement=" + version}>Open placement</Jump>
    </div>
  </section>;
}

export function ReviewSource({ origin: r }: { origin: ReviewOrigin }) {
  const { coverage } = r;
  return <section aria-label="Review evidence" className="study-origin">
    <div className="cloud-bar">
      <div className="cloud-actions">
        <State value={r.action === "review" ? "review" : "hold"} label={r.action === "review" ? "Review" : "On hold"} />
        <span>Experiment <code title={r.id}>{short(r.id)}</code></span>
        <small>{r.cases} cases replayed · {r.confirmed ? "Confirmed" : "Unconfirmed"}</small>
      </div>
      <div className="cloud-actions">
        <CloudLink className="ref" href={"/studio?study=" + r.id}>Inspect experiment</CloudLink>
        <CloudLink className="ref" href={"/map?focus=" + encodeURIComponent("experiment:" + r.id)}>View links</CloudLink>
      </div>
    </div>
    <div className="study-conditions">
      {r.issues.length > 0 && <ul>{r.issues.map(issue => <li key={issue}>{reviewConcerns[issue]}</li>)}</ul>}
      <details>
        <summary>Review scope and evidence</summary>
        <p>{r.selected ? "Candidate " + r.selected : "Baseline"} · {r.candidates} options · {r.incomplete} of {r.checked} selected cases incomplete.</p>
        {r.challenge && <>
          <p>{r.challenge.simulations} simulations · {r.challenge.rounds} challenge rounds · {r.challenge.generated} additional cases</p>
          <p>{r.challenge.families} distinct directions in validation. Opposite signs count together.</p>
        </>}
        {r.fit && <>
          <p>{r.fit.signals} signals · {r.fit.training} design and {r.fit.reserved} reserved readings · {r.fit.admissible} sets in tolerance.</p>
          <p>{r.fit.stable} of {r.fit.folds} fits retained the selection · {r.fit.transferred} passed the omitted trace.</p>
          {coverage?.traces && <p>{coverage.traces.reused} reserved traces repeated · {coverage.traces.seenInDesign} also used in design.</p>}
        </>}
        {r.search && <>
          <p>{r.search.evaluated} of {r.search.affordable} affordable designs attempted · {r.search.total} combinations · {r.search.invalid} invalid · {r.search.frontier} distinct trade-offs.</p>
          <p>{r.search.changes} installations · {r.search.cost} of {r.search.budget} cost units
            {r.search.risk!==undefined && " · "+Number((100*r.search.risk).toPrecision(5))+"% mission risk · "+r.search.shared+" shared causes"}.</p>
        </>}
        {coverage && <p>{coverage.design} design and {coverage.reserved} validation conditions. {coverage.reused} reused and {coverage.seenInDesign} seen in design across {r.compared} recent {r.compared === 1 ? "experiment" : "experiments"} at draft time.</p>}
        <p>Reviewers decide on the report only. Model changes and deployment require separate decisions.</p>
        <p>Engine <code>{r.engine}</code> · Source <code title={r.release}>{short(r.release)}</code></p>
        <p>Evidence digest <code>{r.digest}</code></p>
      </details>
    </div>
  </section>;
}
