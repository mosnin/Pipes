import type {Result} from "./solve";

type Term = Result["terms"][number];
type Span = Term & {from: number};

// In order of increasing slope, a line takes over only after its last
// intersection with the active envelope. Remove spans made unreachable
// by that new line. The display never decides capacity.
export function activeLines(terms: Term[]) {
  const spans: Span[] = [];
  for (const term of terms) {
    let from = 0;
    while (spans.length) {
      const previous = spans[spans.length - 1];
      from = (previous.fixed - term.fixed) / (term.copies - previous.copies);
      if (from > previous.from) break;
      spans.pop();
    }
    spans.push({...term, from: spans.length ? from : 0});
  }
  return spans;
}

export function chart(result: Result, limit: number) {
  const fit = result.maximum ?? 0, asked = result.probe?.amount ?? 0;
  const upper = Math.max(1, Math.ceil(Math.max(fit + 1, asked) * 1.18));
  const spans = activeLines(result.terms).filter(s => s.from < upper);
  const last = spans[spans.length - 1];
  const points = spans.map(s => ({x: s.from, y: s.fixed + s.from * s.copies}));
  const peak = last.fixed + last.copies * upper;
  points.push({x: upper, y: peak});
  const right = Math.max(1, limit, peak);
  const x = (n: number) => n * 600 / upper;
  const y = (n: number) => 144 - n * 130 / right;
  const path = points.map(({x: amount, y: used},i) => (i ? "L" : "M") + x(amount) + "," + y(used)).join(" ");
  return {x,y,path,upper,peak};
}
