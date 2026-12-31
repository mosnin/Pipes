import { atDelay, type Table } from "./model";
import { solve } from "./solve";

type Choice = { control: number[]; cost: number | null; table: Table };
type Price = { control: number[]; cost: number; through: number };

function dominates(a: Price, b: Price) {
  return a.control.length <= b.control.length && a.cost <= b.cost && a.through >= b.through
    && (a.control.length < b.control.length || a.cost < b.cost || a.through > b.through);
}

/** If a policy works with a slower report, it also works by keeping an
 * earlier report private until it is due. Failure and increasing prices
 * are monotone. A table without reports is the last distinct delay. */
function curve(table: Table) {
  const prices: Price[] = [];
  for (const delay of table.turns.keys()) {
    const { cost } = solve(atDelay(table, delay));
    if (cost === null) break;
    const last = prices.at(-1);
    if (last?.cost === cost) last.through = delay;
    else prices.push({ control: table.control, through: delay, cost });
    // All later observations are also empty.
    if (table.worlds.length === 1) {
      prices.at(-1)!.through = table.turns.length - 1;
      break;
    }
  }
  return prices;
}

/** Scan only confirmed passes. At most 64 assignments, 64 words and
 * six distinct delays. Reprice the words once per assignment and vary
 * only the report stream. Keep distinct tied assignments for review. */
export function tradeoffs<T extends Choice>(choices: T[]) {
  const prices: Price[] = [];
  const options = choices.map(choice => {
    const { table, ...row } = choice;
    // If even a fully informed dispatcher fails, time cannot help.
    const caps = table.worlds.some(w => !w.paths.some(p => p.allowed)) ? [] : curve(table);
    prices.push(...caps);
    return { ...row, through: caps.find(p => p.cost === choice.cost)?.through ?? null,
      latest: caps.at(-1)?.through ?? null };
  });
  options.sort((a, b) => Number(a.cost === null) - Number(b.cost === null)
    || a.control.length - b.control.length || (a.cost ?? 0) - (b.cost ?? 0)
    || (b.through ?? -1) - (a.through ?? -1) || (b.latest ?? -1) - (a.latest ?? -1));
  const frontier = prices.filter(p => !prices.some(q => dominates(q, p)))
    .sort((a, b) => a.control.length - b.control.length || a.cost - b.cost || b.through - a.through);
  return { options, frontier };
}
