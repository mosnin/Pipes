// @vitest-environment node
import { describe, it, expect } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { extract } from "@/domain/studio/composition";
import { deskBench } from "@/domain/studio/examples/desks";
import { explore } from "@/domain/studio/states";
import { extractProof, verifyProof } from "@/domain/studio/interfaces/proof";
import { compare, pathTo, witness } from "@/domain/studio/interfaces/compare";
import { type Machine, machine, LIMITS, Budget, Observer, type Port } from "@/domain/studio/interfaces/machine";

const bench = assemble(deskBench());
const at = (path: string, expanded = false) => machine(explore(assemble(extract(bench, path))), expanded ? "expanded" : "boundary");
const standard = at("standard");

function graph(roles: Port["role"][], rows: (number[][] | null)[]): Machine {
  return {
    ports: roles.map((role, id) => ({id: String(id), name: "E"+id, role})),
    nodes: rows.map((edges, from) => ({
      terminal: edges === null, out: (edges || []).map(([action,to]) => ({from,action,to})),
    })),
  };
}

describe("observational comparison of mounted services", () => {
  it("finds a refusal after an invisible step and replays a single concrete history on each side", () => {
    const right = at("express");
    const result = compare(standard, right);
    expect(result).toMatchObject({status:"differs",failure:{event:"cancel",cause:"refused"}});
    const example = witness(standard, right, result)!;
    expect(example.events).toEqual(["submit"]);
    expect(example.before.moves.map((m) => m.event)).toEqual(["submit","cancel"]);
    expect(example.after.moves.map((m) => m.event)).toEqual(["submit","team.agent.prepare"]);
    expect(example.after).toMatchObject({enabled:false,supported:1,total:2});
  });

  it("allows internal preparation but exposes it when the caller sees every event", () => {
    const checked = at("checked");
    for (const semantics of ["peer", "service"] as const) {
      expect(compare(standard, checked, semantics)).toMatchObject({status:"refines"});
      expect(compare(checked, standard, semantics)).toMatchObject({status:"refines"});
    }
    expect(compare(standard, at("checked", true))).toMatchObject({
      status:"differs", failure:{event:"team.agent.prepare",cause:"unexpected"}
    });
  });
  it("distinguishes an optional response from a rendezvous and makes the comparison directional", () => {
    const limited = at("review");
    expect(compare(standard, limited)).toMatchObject({status:"refines"});
    expect(compare(limited, standard)).toMatchObject({status:"differs",failure:{event:"approve",cause:"unexpected"}});
    expect(compare(standard, limited, "peer")).toMatchObject({status:"differs",failure:{event:"approve",cause:"missing"}});
  });
  it("reconstructs private divergence even when a public way out exists", () => {
    const polling = at("polling");
    const check = compare(standard, polling);
    expect(check).toMatchObject({status:"differs",failure:{event:"#spin"}});
    const w = witness(standard, polling, check)!;
    expect(w.after.cycleAt).toBe(2);
    expect(w.after.moves.map((m) => m.event)).toEqual(["submit","team.agent.prepare","team.agent.poll"]);
    expect(w.after.moves.at(-1)?.from).toBe(w.after.moves.at(-1)?.to);
  });
  it("keeps external child actions visible even without a public alias", () => {
    const source = deskBench();
    const inner = source.definitions.find((x) => x.id === "standard_agent")!;
    inner.protocol!.transitions.push({from:"open",on:"recheck",to:"open",external:true});
    const model = assemble(extract(assemble(source),"standard"));
    const port = machine(explore(model),"boundary").ports.find((p) => p.id.endsWith("recheck"));
    expect(port).toMatchObject({id:"team.agent.recheck",role:"input"});
  });
  it("compares obligations only after allowed inputs and diagnoses ownership reversal", () => {
    const a = graph(["input","input","reply"], [[[0,0]]]);
    const b = graph(["input","input","reply"], [[[0,0],[1,1]],[[2,1]]]);
    expect(compare(a,b).status).toBe("refines");
    expect(compare(b,a)).toMatchObject({status:"differs",failure:{event:"1",cause:"refused"}});
    expect(compare(a,b,"peer")).toMatchObject({status:"differs",failure:{event:"1",cause:"unexpected"}});
    b.ports[0].role="reply";
    expect(compare(a,b)).toMatchObject({status:"differs",failure:{event:"0",cause:"direction"}});
  });
  it("tells a terminal from deadlock, quiet waiting and a possible endless hidden chain", () => {
    const done = graph([], [null]);
    expect(compare(done,graph([],[[]]))).toMatchObject({status:"differs",failure:{event:"#stuck"}});
    expect(compare(done,graph(["input"],[[[0,0]]]))).toMatchObject({status:"differs",failure:{event:"#wait"}});
    expect(compare(done,graph(["private"],[[[0,1]],[[0,2]],[[0,1]]]))).toMatchObject({status:"differs",failure:{event:"#spin"}});
  });
  it("uses quiet observations to narrow hypotheses without throwing away immediate refusals", () => {
    const a=graph(["private","input","reply"],[[[0,1],[1,0]],[[1,2]],[[2,0]]]);
    const o=new Observer(a,new Budget());
    const start=o.close([0]);
    expect(start.states).toEqual([0,1]);
    expect(start.offers.get("1")?.required).toBe(true);
    expect(o.successors(start,new Set(["#wait"])).get("#wait")).toEqual(new Set([1]));
    const r=compare(a,a);
    expect(r.status).toBe("refines");
    const first = r.pairs[0].moves.get("#wait")!;
    expect(r.pairs[first].after.states).toEqual([1]);
    expect(pathTo(r,first).events).toEqual(["#wait"]);
  });
  it("reports resource and exploration limits separately from behavioral differences", () => {
    for (const limit of ["pairs","arcs","memberships","work"]) {
      const result = compare(standard,standard,"service",{...LIMITS,[limit]:0});
      expect(result).toMatchObject({status:"incomplete"});
    }
    expect(compare(standard,{...standard,truncated:"states"}).status).toBe("incomplete");
    expect(()=>compare(standard,graph(["reply"],[[[0,0],[0,0]]]))).toThrow(/one destination/);
  });
});

// The proof checker recomputes all reachable obligations using the concrete
// graphs. A digest match alone would not detect an incorrect algorithm.
describe("closed relations and counterexamples", () => {
  it("rejects omitted, reordered, extra and substituted concrete states and false refusals", () => {
    const a = at("standard"), b = at("checked");
    const ok = extractProof(compare(a,b,"peer"))!;
    if (ok.outcome !== "refines") throw Error("Expected a closed relation");
    expect(verifyProof(a,b,"peer",ok)).toBe(true);
    for (const edit of [
      (r:typeof ok) => r.relation.pop(),
      (r:typeof ok) => r.relation[1][1].reverse(),
      (r:typeof ok) => r.relation.push([[1],[1]]),
      (r:typeof ok) => r.relation[0][1].push(999),
      (r:typeof ok) => r.relation.push(r.relation[0]),
    ]) {
      const changed=structuredClone(ok);
      edit(changed);
      expect(verifyProof(a,b,"peer",changed)).toBe(false);
    }
    const bad=at("express"), diff=extractProof(compare(a,bad))!;
    if (diff.outcome !== "differs") throw Error("Expected a failure");
    expect(verifyProof(a,bad,"service",diff)).toBe(true);
    expect(verifyProof(a,bad,"service",{...diff,event:"approve"})).toBe(false);
    expect(verifyProof(a,bad,"service",{...diff,history:[]})).toBe(false);
    expect(verifyProof(a,b,"service",diff)).toBe(false);
    expect(verifyProof(a,bad,"service",ok)).toBe(false);
  });
  it("replays generated proofs and all concrete branches on 1,024 pairs of cyclic interfaces", () => {
    let seed = 128041;
    const draw = (n: number) => {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      return Math.floor(seed/2**32*n);
    };
    const random = () => {
      const count=2+draw(6);
      return graph(["input","input","reply","reply","private","private"],Array.from({length:count},() =>
        draw(13) === 0 ? null : Array.from({length: 6},(_,i)=>[i,draw(count)]).filter(()=>draw(3)===0)));
    };
    let found=0, yes=0, cycles=0;
    for (let i=0;i<1024;i++) {
      const a=random(), b=i%4===0 ? structuredClone(a) : random();
      for (const mode of ["peer","service"] as const) {
        const result=compare(a,b,mode);
        const proof=extractProof(result);
        if(!proof)throw Error("unexpected limit "+i);
        if(!verifyProof(a,b,mode,proof))throw Error("failed independent verification "+i);
        if (proof.outcome==="refines") {yes++;continue;}
        const w=witness(a,b,result)!;
        found++;
        for (const [side,machine] of [[w.before,a],[w.after,b]] as const) {
          let state=0;
          const visible: string[]=[];
          for (const [j,step] of side.moves.entries()) {
            if(step.from!==state)throw Error("spliced state "+i);
            if(j===side.cycleAt)cycles++;
            if(step.event==="#wait") {
              const o=new Observer(machine,new Budget());
              if(!o.offers(state,step.event)||step.to!==state)throw Error("invalid observation");
            }else if(!machine.nodes[state].out.some((s)=>machine.ports[s.action].id===step.event&&s.to===step.to))throw Error("unreachable edge");
            if(!step.private)visible.push(step.event);
            state=step.to;
          }
          if(side.cycleAt!==undefined&&side.moves[side.cycleAt].from!==state)throw Error("open cycle");
          const suffix=side.enabled&&!proof.event.startsWith("#")?[proof.event]:[];
          if(visible.join()!==proof.history.concat(suffix).join())throw Error("history mismatch "+i);
        }
      }
    }
    expect([yes>512,found>1000,cycles>0]).toEqual([true,true,true]);
  });
});
