// An immediate dominator is the nearest prior vertex on every directed route.
// Intersect predecessor chains in reverse postorder, including back edges
// until a fixed point. See Cooper, Harvey & Kennedy (2001), figure 3.
export function mandatory(out: number[][], incoming: number[][], root: number) {
  const seen = new Uint8Array(out.length);
  const stack = [root], edge = new Uint32Array(out.length), order: number[] = [];
  seen[root] = 1;
  while (stack.length) {
    const here = stack[stack.length - 1];
    if (edge[here] === out[here].length) {
      order.push(stack.pop()!);
      continue;
    }
    const next = out[here][edge[here]++];
    if (seen[next]) continue;
    seen[next] = 1;
    stack.push(next);
  }
  order.reverse();
  const position = new Int32Array(out.length).fill(-1);
  const prior = new Int32Array(out.length).fill(-1);
  order.forEach((v, i) => { position[v] = i; });
  prior[root] = root;
  let changed = true, steps = 0;
  const charge = () => {
    if (++steps > 12_000_000) throw new Error("Too many work graph intersections. Reduce the workspace window.");
  };
  while (changed) {
    changed = false;
    for (let i = 1; i < order.length; i++) {
      const v = order[i];
      let joint = -1;
      for (let p of incoming[v]) {
        charge();
        if (prior[p] < 0) continue;
        if (joint < 0) joint = p;
        while (p !== joint) {
          charge();
          if (position[p] > position[joint]) p = prior[p];
          else joint = prior[joint];
        }
      }
      if (joint !== prior[v]) {
        prior[v] = joint;
        changed = true;
      }
    }
  }
  // Tree descendants (strict) disappear when that single record is
  // excluded. Root and unreachable vertices have no prior record.
  const lost = new Int32Array(out.length);
  for (let j = order.length - 1; j > 0; j--) {
    const v = order[j];
    lost[prior[v]] += 1 + lost[v];
  }
  prior[root] = -1;
  return { prior, lost, steps };
}
