import { tally, type VoteLimit } from "./majority";
import type { BenchmarkInfo, Observation } from "./benchmark";
import { invalid, planOf, type Plan } from "./plan";

type Row = { route: string; correct: boolean; spent: number; tokens?: number };
type Pair = { index: number; baseline: boolean; repetition: number; slot: number };
export type VoteOrigin = { benchmark: string; task: string; limit: VoteLimit; method: "route-votes.v1" };

export function panelPlan(plan: Plan, origin: VoteOrigin) {
  const source = plan.tasks.find((t) => t.id === origin.task);
  if (!source?.routes || source.measurement || source.kind !== "agent" || source.needs.length || source.voteLimit) invalid("Choose a single-sample entry decision.");
  return planOf({ ...plan, tasks: plan.tasks.map((t) => t.id === source.id ? { ...t, voteLimit: origin.limit } : t) });
}

function replay(cases: Row[][], limit: 1 | VoteLimit) {
  let correct = 0, gains = 0, losses = 0, splits = 0, calls = 0, spend = 0, tokens = 0;
  let metered = true;
  for (const rows of cases) {
    let winner: Row | undefined;
    const votes: string[] = [];
    for (const row of rows.slice(0, limit)) {
      calls++;
      spend += row.spent;
      if (row.tokens === undefined) metered = false;
      else tokens += row.tokens;
      votes.push(row.route);
      if (limit === 1) { winner = row; break; }
      const vote = tally(votes, limit);
      if (vote.state === "pending") continue;
      if (vote.state === "chosen") winner = row;
      break;
    }
    if (!winner) splits++;
    if (winner?.correct) correct++;
    if (winner?.correct && !rows[0].correct) gains++;
    if (!winner?.correct && rows[0].correct) losses++;
  }
  return { limit, cases: cases.length, correct, gains, losses, splits, calls,
    saved: cases.length * limit - calls, spend, tokens: metered ? tokens : null };
}
type Score = ReturnType<typeof replay>;
export type VoteStudy = {
  state: "ineligible" | "keep" | "check" | "proposal";
  reason: string;
  fit?: Score[];
  confirmation?: Score[];
  origin?: VoteOrigin;
};

/** Decide the panel size on odd-numbered cases only. Confirm the frozen choice
 * once on the even-numbered cases. The vote rule sees no correctness scores.
 * No cross-case pooling of calls or resampling of individual repetitions. */
export function voteStudy(info: BenchmarkInfo, trials: Pair[], seen: Map<number, Observation>): VoteStudy | undefined {
  if (info.grader !== "route" || info.repetitions < 3) return;
  if (info.normalizedDuplicates) return { state: "ineligible", reason: "Some cases have the same normalized input. Use independent examples for selection and confirmation." };
  if (info.cases < 12) return { state: "ineligible", reason: "Use at least 12 distinct cases to separate selection and confirmation." };
  const cases: Row[][] = Array.from({ length: info.cases }, () => []);
  for (const t of trials) {
    if (t.baseline) continue;
    const row = seen.get(t.slot);
    if (!row?.decision || !row.route || row.state !== "completed" || row.pass === undefined ||
        cases[t.index].length !== t.repetition - 1) {
      return { state: "ineligible", reason: "Each candidate project must finish with one recorded entry decision and no retry on that step." };
    }
    cases[t.index].push({ route: row.route, correct: row.pass, spent: row.decision.spent, tokens: row.decision.tokens });
  }
  if (cases.some((c) => c.length !== info.repetitions)) return { state: "ineligible", reason: "Some decisions are missing." };
  const training = cases.filter((_, i) => i % 2 === 0);
  const limits: (1 | VoteLimit)[] = info.repetitions === 5 ? [1, 3, 5] : [1, 3];
  const fit = limits.map((limit) => replay(training, limit));
  const eligible = (s: Score) => s.gains > 0 && s.losses === 0 && s.splits === 0;
  const best = fit.filter(eligible).sort((a, b) => b.correct - a.correct || a.calls - b.calls || a.limit - b.limit)[0];
  if (!best || best.limit === 1) return { state: "keep", fit, reason: "No panel improved the selection cases without regressions or splits. Keep one call." };
  const fresh = cases.filter((_, i) => i % 2 === 1);
  const confirmed = replay(fresh, best.limit);
  const confirmation = [replay(fresh, 1), confirmed];
  if (!eligible(confirmed)) {
    return { state: "check", fit, confirmation, reason: "The selected size failed to improve the held-out cases without regressions or splits. Keep one call." };
  }
  return { state: "proposal", fit, confirmation, reason: "The selected size improved both groups with no new mistakes or splits. Check the added cost and retest on fresh cases.",
    origin: { method: "route-votes.v1", task: info.output, benchmark: info.id, limit: best.limit } };
}
