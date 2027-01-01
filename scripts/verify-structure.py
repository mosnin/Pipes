"""Check the Structure view independently on every built-in assembly.

Run python3 scripts/verify-structure.py in a checkout with npm dependencies.
Only trusted examples are read. No server, credentials or network required.
"""
import json
import subprocess
from collections import Counter
from pathlib import Path

# Extract raw, post-port-resolution inputs separately from the claims.
SAMPLE = """
import {createJiti} from "jiti";
const j = createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {assemble}=j("./src/domain/studio/assemble");
const {EXAMPLES}=j("./src/domain/studio/examples");
const {indexStructure,partition}=j("./src/domain/studio/structure/tree");
const records=[];
for (const e of EXAMPLES) {
  const a=assemble(e.build());
  const record={id:e.id,
    tree:[...a.scopes.values()].map(s=>[s.path,s.definition.id,s.definition.parts.map(p=>p.id)]),
    links:a.wires.map((w,r)=>[r,w.source,w.target,w.kind]),
    quantities:[...a.variables.values()].map(v=>[v.path,v.part.kind]),
    aliases:[...(a.sharing?.members.keys()??[])],
    checks:a.goals.filter(m=>m.min!==undefined||m.max!==undefined).map(m=>m.variable),
    directions:{}};
  for(const dir of ['wiring','influence']) {
    const x=indexStructure(a,dir);
    const claims={items:x.items.map(n=>[n.path,n.lo,n.hi,n.incoming,n.outgoing,n.inside,
                        n.variables,n.systems,n.checks,n.aliases,n.key,n.height]),
                  wires:x.edges.map(e=>[e.rank,e.wire.source,e.wire.target]),views:[]};
    for (const [scope] of a.scopes) {
      const choose=x.tips.filter(t=>!scope||t.path===scope||t.path.startsWith(scope+"."));
      const pinned=choose.reduce((a,b)=>a.depth>b.depth?a:b).path;
      for(const [depth,focus] of [[1,scope],[2,scope],[3,scope],[33,scope],[1,pinned]]){
        const v=partition(x,scope,{depth,focus});
        claims.views.push({scope,depth,focus,shown:v.shown.map(n=>n.path),ends:v.ends.map(n=>n.path),
          drawn:v.drawn,folded:v.folded,groups:v.groups.map(g=>[g.from,g.to,g.edges.map(k=>k.rank)])});
      }
    }
    record.directions[dir]=claims;
  }
  records.push(record);
}
process.stdout.write(JSON.stringify(records));
"""


def collect():
    out = subprocess.run(["node", "--input-type=module", "-"], input=SAMPLE,
                         text=True, capture_output=True, cwd=Path(__file__).resolve().parents[1])
    if out.returncode:
        raise RuntimeError(out.stderr)
    return json.loads(out.stdout)


def includes(branch, address):
    return not branch or address == branch or address.startswith(branch + ".")


def level(address):
    return address.count(".") + 1 if address else 0


def order(systems):
    pending, result = [""], []
    while pending:
        address = pending.pop()
        result.append(address)
        if address in systems:
            pending.extend(reversed(systems[address]))
    return result


def source(record, direction):
    systems = {p: [".".join(filter(None, (p, i))) for i in parts] for p, _, parts in record["tree"]}
    names = order(systems)
    definitions = {p: d for p, d, _ in record["tree"]}
    leaves = [s for s in names if not systems.get(s)]
    parts = dict(record["quantities"])
    assert len(set(names)) == len(names)
    assert set(names) == set(systems) | set(parts)
    wires = []
    for idx, a, b, kind in record["links"]:
        if direction == "influence" and kind == "material":
            if "cloud" in (parts[a], parts[b]):
                continue
            if parts[a] == "stock":
                a, b = b, a
        wires.append([idx, a, b])
    rows = {}
    for address in names:
        subset = {item for item in names if includes(address, item)}
        slots = [z for z, key in enumerate(leaves) if key in subset]
        assert slots == list(range(slots[0], slots[-1]+1))
        types = Counter((a in subset, b in subset) for _, a, b in wires)
        quantity = len(subset.intersection(parts))
        parent, _, last = address.rpartition(".")
        definition = definitions[address] if address in systems else definitions[parent] + "." + last
        rows[address] = [
            address, slots[0], slots[-1]+1, types[False, True], types[True, False], types[True, True],
            quantity, len(subset)-quantity, sum(g in subset for g in record["checks"]),
            len(subset.intersection(record["aliases"])), definition,
            max(map(level, subset))-level(address),
        ]
    return names, leaves, wires, rows


def project(raw, scope, depth, focus):
    names, leaves, wires, rows = raw
    ids = {key: i for i, key in enumerate(names)}
    visible = [scope]
    for address in names:
        if address == scope or not includes(scope, address):
            continue
        parent = address.rpartition(".")[0]
        if level(address)-level(scope) <= depth or (parent != focus and includes(parent, focus)):
            visible.append(address)
    parents = {n.rpartition(".")[0] for n in visible[1:]}
    ends = [p for p in visible if p not in parents]
    owner = {}
    for key in leaves:
        if not includes(scope, key):
            continue
        found, = [p for p in ends if includes(p, key)]
        owner[key] = ids[found]
    groups, folded = {}, 0
    for r, a, b in wires:
        if a not in owner or b not in owner:
            continue
        if owner[a] == owner[b]:
            folded += 1
        else:
            groups.setdefault((owner[a], owner[b]), []).append(r)
    drawn = sum(map(len, groups.values()))
    assert drawn + folded == rows[scope][5]
    return dict(scope=scope, depth=depth, focus=focus, shown=visible, ends=ends, drawn=drawn,
                folded=folded, groups=[[s, t, g] for (s, t), g in groups.items()])


def verify(records):
    assert records and len({m["id"] for m in records}) == len(records)
    result = Counter(models=len(records))
    for record in records:
        assert set(record["directions"]) == {"wiring", "influence"}
        for direction, actual in record["directions"].items():
            raw = source(record, direction)
            names, _, wires, rows = raw
            assert list(rows.values()) == actual["items"], (record["id"], direction)
            assert wires == actual["wires"]
            assert len(actual["views"]) == 5*len(record["tree"])
            result.update(items=len(names), wires=len(wires))
            for view in actual["views"]:
                prediction = project(raw, view["scope"], view["depth"], view["focus"])
                assert view == prediction, (record["id"], direction, view["scope"], view["depth"])
                result.update(views=1, visible=len(prediction["shown"]), grouped=prediction["drawn"],
                              folded=prediction["folded"])
    return dict(result)


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O to enable verification.")
    print(json.dumps(verify(collect()), sort_keys=True))
