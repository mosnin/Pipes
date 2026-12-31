import { assemble } from "../../assemble";
import { evaluate } from "../../evaluate";
import { book, component, constant, measure, output } from "../../examples/helpers";
import { fail, protocolSchema, scenarioSchema, type Book } from "../../format";
import { explore } from "../../states";
import type { ReportingStudy } from "./study";
import { symbol } from "./model";

type Move = { on: string; external: boolean; name: string; at: number; command: number };
type Trace = { index: number; events: Move[]; order: string; cost: number };

function traces(report: ReportingStudy): Trace[] {
  const { result, table } = report;
  if (result.cost === null) fail("A complete response is required to export a dispatcher.");
  return result.selected.map(({ index, actions, order, cost }, i) => {
    const events: Move[] = [];
    const { seen } = table.worlds[i];
    for (const [j, turn] of table.turns.entries()) {
      const earlier = turn - table.terms.delay - 1;
      const signal = seen[j], action = actions[j];
      if (signal !== "-") events.push({
        on: "report_" + earlier + "_" + signal.toLowerCase(), external: true,
        name: "Turn " + turn + " · receive " + signal + " from turn " + earlier,
        at: j, command: 0
      });
      // An unreported choice is absent from the event alphabet. A public
      // clock edge advances the system without encoding the hidden lane.
      events.push(action === "-" ? {
        on: "tick_" + turn, external: true, name: "Turn " + turn + " · outside tick", at: j + 0.5, command: 0
      } : {
        on: "issue_" + turn + "_" + action.toLowerCase(), external: false,
        name: "Turn " + turn + " · issue " + action, at: j + 0.5, command: action.charCodeAt(0) - 64
      });
    }
    return { index, order, cost, events };
  });
}

type State = { id: string; command: number; next: (Move & { to: string })[] };

function fold(paths: Trace[]) {
  const states: State[] = [];
  const intern = new Map<string, string>();
  function build(rows: Trace[], depth: number): string {
    const groups = new Map<string, Trace[]>();
    for (const row of rows) {
      const edge = row.events[depth];
      if (!edge) continue;
      const group = groups.get(edge.on);
      if (group) group.push(row);
      else groups.set(edge.on, [row]);
    }
    const next = [...groups].sort(([a], [b]) => a < b ? -1 : 1).map(([, subset]) =>
      ({ ...subset[0].events[depth], to: build(subset, depth + 1) }));
    if (next.some(e => !e.external) && next.length !== 1)
      fail("The dispatcher used an unavailable observation.");
    const key = JSON.stringify(next.map(e => [e.on, e.to]));
    const existing = intern.get(key);
    if (existing) return existing;
    if (states.length >= 64) fail("Divide this policy into shorter reporting intervals.");
    const id = "q" + states.length;
    intern.set(key, id);
    states.push({ id, next, command: next[0]?.command ?? 0 });
    return id;
  }
  const initial = build(paths, 0);
  return { initial, states: states.reverse() };
}

/** Compile a standalone observer on a normalized turn clock. It has no
 * port for earlier private choices until the specified report arrives. */
export function reportingBook(report: ReportingStudy, study?: string): Book {
  const paths = traces(report);
  const { table, summary } = report;
  const { states, initial } = fold(paths);
  const end = states.find(s => !s.next.length)!;
  const fixed = summary.fixed.map(symbol).join("");
  const note = "Standalone reporting policy for design " + summary.ids.join(" and ") +
    (fixed ? " after " + fixed : "") + ". " + summary.streams.map((s, i) => symbol(i) + " = " + s).join(". ") +
    ". Outside choices arrive " + (table.terms.delay + 1) + " turns later. " +
    "Accept due reports on integer ticks. On half ticks issue one command or accept an outside tick. " +
    "Output 0 waits, 1 through " + summary.streams.length + " select streams in order. " +
    "Worst cost " + summary.cost + " for " + paths.length + " histories. " +
    (study ? "Study " + study + ". " : "") +
    (summary.verified ? "" : "Review source state checks. ") +
    "This draft cannot send commands. Check timing and binding in the receiving system.";
  const def = component("reporting", "Delayed dispatcher", note,
    [constant("command", "Next command", 0), constant("finished", "Sequence complete", 0)], [],
    [output("command", "Next command"), output("finished", "Sequence complete")],
    [measure("Next command", "command"), measure("Sequence complete", "finished")]);
  def.protocol = protocolSchema.parse({
    initial,
    states: states.map(s => ({ id: s.id, terminal: s === end,
      name: s === end ? "Done" : s.next[0].on.startsWith("report_")
        ? "Receive report · " + s.id : s.next[0].name + " · " + s.id })),
    transitions: states.flatMap(s => s.next.map(({ to, name, on, external }) =>
      ({ from: s.id, to, name, on, external }))),
    rules: [{ id: "complete", name: "Reach the last turn", kind: "eventually", when: [{ state: end.id }] }]
  });
  const model = book(table.turns.length, 0.5, "turn", def);
  const couplings = [
    ...states.map(s => ({ machine: "", state: s.id, parameter: "command", value: s.command })),
    { machine: "", state: end.id, parameter: "finished", value: 1 }
  ];
  function exercise({ order, index, events }: Trace) {
    return scenarioSchema.parse({ id: "order_" + index, name: "Order " + index + " · " + order, couplings,
      commands: events.map(({ at, on }) => ({ at, event: on })) });
  }
  const worst = paths.find(p => p.cost === summary.cost)!;
  model.scenarios = [...new Set([paths[0], worst, paths.at(-1)!])].map(exercise);
  verifyCompilation(model, states, paths, table.terms.prices.length, exercise);
  return model;
}

function verifyCompilation(model: Book, states: State[], paths: Trace[], width: number,
  exercise: (trace: Trace) => ReturnType<typeof scenarioSchema.parse>) {
  const a = assemble(model), graph = explore(a);
  if (!graph.ok || !graph.complete || graph.nodes.length !== states.length)
    fail("The reporting component did not reproduce its state count.");
  for (const path of paths) {
    let cursor = 0;
    for (const move of path.events) {
      const node = graph.nodes[cursor];
      const edge = node.out.find(e => graph.network.actions[e.action].id === move.on);
      const count = move.on.startsWith("report_") ? width : 1;
      if (!edge || node.out.length !== count || graph.network.actions[edge.action].external !== move.external)
        fail("The reporting component changed an input or a decision.");
      cursor = edge.to;
    }
    if (!graph.nodes[cursor].terminal) fail("A reporting trace did not finish.");
    // Test every history, including the ones omitted from the small
    // example set. Read the new state after the integer report and before
    // the half-tick command. A command transition can change the next
    // value immediately, so polling after it would lose that turn.
    const spec = exercise(path);
    const bound = { ...a, book: { ...a.book, scenarios: [spec] } };
    for (const fine of [false, true]) {
      const { events, readings, run } = evaluate(bound, {}, fine, false, spec.id);
      if (!events?.ok || readings[1].value !== 1)
        fail("The reporting controller did not finish on both clocks.");
      for (const event of path.events) {
        if (Number.isInteger(event.at)) continue;
        const start = (event.at - 0.5) / run.dt;
        const stop = event.at / run.dt;
        for (let i = start; i < stop; i++) {
          if (run.series.command[i] !== event.command || run.series.finished[i] !== 0)
            fail("The dispatcher did not hold the chosen command up to its due time.");
        }
        if (run.series.finished[stop] !== Number(event === path.events.at(-1)))
          fail("The dispatcher changed the completion tick.");
      }
    }
  }
}
