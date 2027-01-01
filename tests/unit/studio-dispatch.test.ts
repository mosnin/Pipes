import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { evaluate } from "@/domain/studio/evaluate";
import { example } from "@/domain/studio/examples";
import { explore } from "@/domain/studio/states";
import { study, type Study } from "@/domain/studio/study";
import { authority, blockers, boundary, decide, follow, retained, type Game } from "@/domain/studio/schedules/authority";
import { dispatch, dispatchAt, assignment } from "@/domain/studio/schedules/dispatch";
import { dispatchBook } from "@/domain/studio/schedules/component";
import { coordinatePolicy } from "@/domain/studio/schedules/coordination";
import { dispatchProof } from "@/domain/studio/schedules/dispatch-proof";
import { generateSchedules } from "@/domain/studio/schedules/family";
import { orderResults } from "@/domain/studio/schedules/run";
import { mountPolicy, rehearsePolicy } from "@/domain/studio/schedules/rehearse";
import { burstOrders, pressOrders, startingOrders } from "@/domain/studio/schedules/seed";
import { strategy, walk } from "@/domain/studio/schedules/strategy";
import { turnRequests } from "@/domain/studio/schedules/turn-requests";

const press=assemble(example("shifts")),fleet=assemble(example("bursts"));
let line:Study,teams:Study;
const shifts=()=>line??=study(press,startingOrders(press));
const bursts=()=>teams??=study(fleet,startingOrders(fleet));
const equal:Game={width:2,slots:2,fixed:[],outcomes:["pass","fail","fail","pass"]};
const indices=(d:ReturnType<typeof dispatch>)=>retained(d.root).sort((a,b)=>a-b);

describe("prefix decisions",()=>{
  it("requires a causal response even if a perfect offline match always exists",()=>{
    const early=decide(equal,[1]);
    expect(early).toMatchObject({status:"fail",kept:0,possible:0});
    expect(blockers(early)).toEqual([2,1]);
    expect(()=>strategy(early)).toThrow();
    const late=decide(equal,[2]);
    expect(retained(late)).toEqual([0,3]);
    expect(authority(equal).recommended).toMatchObject({turns:[2],kept:2});
    expect(walk(strategy(late),[1,1])?.owner).toBe("done");
    expect(walk(strategy(late),[1,0])).toBeUndefined();
    expect(boundary(late,1)).toMatchObject({past:[1,0],status:"fail"});
  });

  it("withholds unmeasured choices from the machine while pricing uncertainty",()=>{
    const g:Game={...equal,outcomes:["pass","unknown","unknown","unknown"]};
    const {root,plan}=assignment(g,{outside:[1]});
    expect(plan.minimum).toBeUndefined();
    expect(plan.optimistic).toBe(0);
    expect(root).toMatchObject({status:"unknown",kept:0,possible:4});
    const control=assignment(g).root;
    expect(control).toMatchObject({kept:1,possible:4});
    expect(retained(control)).toEqual([0]);
    expect(blockers(root)).toEqual([2]);
    expect(follow(control,[0,1]).index).toBe(2);
  });

  it("reduces a full four-stream tree to one state per remaining length",()=>{
    const g:Game={slots:12,width:4,fixed:Array(9).fill(1),outcomes:Array(64).fill("pass")};
    const {machine:m,root}=assignment(g);
    expect(m).toMatchObject({prefixes:85,choices:12});
    expect(m!.states).toHaveLength(4);
    expect(m!.states[0].next).toEqual([1,1,1,1]);
    expect(follow(root,[3,3,3]).index).toBe(63);
    expect(()=>follow(root,[4])).toThrow();
    expect(()=>boundary(root,-1)).toThrow();
    expect(()=>authority({...g,slots:10})).toThrow();
    expect(()=>assignment(g,{control:[9]})).toThrow();
    expect(()=>assignment(g,{control:[11,11]})).toThrow();
    expect(()=>assignment(g,{outside:[10],control:[10]})).toThrow();
  });

  it("reports every tied minimum and distinguishes exact history from merged state",()=>{
    const d=dispatch(shifts(),1);
    expect(d.plan.frontier.map(t=>[t.turns,t.kept])).toEqual([[[2,3],6],[[2,4],6],[[2,3,4],8]]);
    expect(indices(d)).toEqual([5,6,7,13,14,15]);
    expect(dispatchAt(d,[0])).toMatchObject({owner:"dispatcher",reachable:true,turn:2});
    expect(dispatchAt(d,[0,0])).toMatchObject({status:"fail",reachable:false,witnesses:2});
    const reduced=dispatch(shifts(),1,{outside:[2]});
    expect(reduced.control).toEqual([1,3]);
    expect(reduced.root.kept).toBe(4);
    expect(dispatch(shifts(),"both")).toMatchObject({ids:[0,1],verified:false});
    expect(dispatch(shifts(),1,{control:[]}).machine).toBeUndefined();
  });

  it("holds on a missing finer clock, including for a two-design comparison",()=>{
    const data=structuredClone(shifts());
    const t=orderResults(data,1,5).fine!;
    data.trials.splice(data.trials.indexOf(t),1);
    expect(dispatch(data,1).game.outcomes[5]).toBe("unknown");
    expect(dispatch(data,"both").game.outcomes[5]).toBe("unknown");
    expect(dispatch(data,0).game.outcomes[5]).toBe("pass");
    expect(()=>dispatch(data,3)).toThrow();
  });

  it("uses only bounded numeric data in a kernel reduction and refuses invalid indices",()=>{
    const d=dispatch(shifts(),1,{outside:[4]});
    d.streams[0]="private marker";
    const proof=dispatchProof(d);
    expect(proof).toContain("theorem minimumOptimistic");
    expect(proof).toContain("available : List Nat := [1,2,3]");
    expect(proof).toContain("decide +kernel");
    expect(proof).not.toMatch(/sorry|native_decide|private marker|axiom /);
    d.control[0]=-1;
    expect(()=>dispatchProof(d)).toThrow();
  });
});

describe("mounted dispatch",()=>{
  it("respects the residual clock, including a fully fixed family",()=>{
    const data=study(press,{schedules:{...pressOrders(),prefix:[1,0]}});
    const d=dispatch(data,1);
    const model=assemble(dispatchBook(d,press.book.time));
    expect(model.book.time).toEqual(press.book.time);
    expect(model.book.scenarios![0].commands[0]).toMatchObject({at:4,event:"turn_3_b"});
    expect(explore(model).ok).toBe(true);
    const fully=study(press,{schedules:{...pressOrders(),prefix:[1,0,1,0]}});
    const fixed=dispatch(fully,1);
    expect(fixed.root.kept).toBe(1);
    expect(()=>dispatchBook(fixed,press.book.time)).toThrow(/one turn/);
    expect(()=>dispatchBook(dispatch(data,1,{control:[]}),press.book.time)).toThrow();
  });

  it("can finish in simulation yet starve under other legal interleavings",()=>{
    const d=dispatch(shifts(),1);
    const {book,verdict:v}=rehearsePolicy(press,shifts(),d,5);
    expect(v).toMatchObject({states:343,complete:true,verified:false,unresolved:1,issues:[{rule:"turn_policy.complete"}]});
    expect(v.witnesses).toMatchObject([{finer:false,attempts:42,signals:21},{finer:true,samples:641}]);
    expect(evaluate(assemble(book),{},false,false,v.id).events?.ok).toBe(true);
    expect(press.book.scenarios).toHaveLength(4);
    expect(()=>rehearsePolicy(press,shifts(),d,0)).toThrow(/retained/);
    expect(()=>mountPolicy(press,shifts(),dispatch(shifts(),"both"))).toThrow(/one design/);
  });

  it("holds every controlled policy edge and all plant choices outside a request",()=>{
    const data=shifts(),d=dispatch(data,1);
    const m=mountPolicy(press,data,d);
    const g=explore(m.model),orders=generateSchedules(press,data.spec.schedules!).orders;
    const paths=indices(d).map(i=>({order:orders[i],...m.program(orders[i])}));
    const {terms,ids}=turnRequests(g,m,data,1,paths);
    expect(ids).toHaveLength(12);
    const r=g.network.regions.find(x=>x.path===m.slot)!;
    for(const e of g.edges) {
      const a=g.network.actions[e.action],s=r.states[g.nodes[e.from].state[r.index]];
      if(!a.external&&(s.id==="waiting" || s.terminal || a.id.startsWith(m.slot+".")))expect(terms.keep.has(e)).toBe(true);
    }
    expect(terms.cut.size).toBe(0);
  });

  it("stages a minimal parity counter and compares the guard and latency tradeoff",()=>{
    const d=dispatch(shifts(),1);
    for(const mode of ["preserve","direct"] as const) {
      const {book,verdict:v}=coordinatePolicy(press,shifts(),d,15,mode);
      expect(v).toMatchObject({status:"verified",order:15,orders:6,minimum:2,counter:{event:"transfer",mode:"wrap",values:2},
        proof:{guards:mode==="direct"?174:5,returnWithin:mode==="direct"?40:56},
        replay:{runs:12,values:148176,attempts:596,signals:21},after:{verified:true,states:686}});
      expect(v.replay!.named.filter(t=>!t.ok)).toHaveLength(4);
      const a=assemble(book);
      expect(explore(a).ok).toBe(true);
      expect(evaluate(a,{},false,false,"dispatch_15").run.series["turn_policy.finished"].at(-1)).toBe(1);
    }
    const held=coordinatePolicy(press,shifts(),dispatch(shifts(),0),5);
    expect(held.verdict.status).toBe("hold");
    expect(held.book).toBeUndefined();
  },30000);

  it("rejects a changed signal receipt or event attempt, even in another admitted order",()=>{
    const data=structuredClone(shifts());
    const d=dispatch(data,1);
    orderResults(data,1,15).row!.observations[0]+=10;
    const held=coordinatePolicy(press,data,d,5);
    expect(held.book).toBeUndefined();
    expect(held.verdict.reason).toMatch(/reproduce/);
    orderResults(data,1,15).fine!.events!.steps[0][1]=0;
    expect(coordinatePolicy(press,data,d,5).verdict.reason).toMatch(/diverged/);
  });

  it("preserves every fleet input, respects the budget and holds on a truncated search",()=>{
    const data=bursts(),d=dispatch(data,1);
    expect(d.machine).toMatchObject({prefixes:127,choices:12});
    const v=coordinatePolicy(fleet,data,d,63).verdict;
    expect(v).toMatchObject({status:"verified",orders:64,proof:{guards:12,returnWithin:61},after:{states:4959,rules:16},
      replay:{runs:64,signals:27,required:6,values:461997}});
    expect(v.counter).toBeUndefined();
    const held=coordinatePolicy(fleet,data,dispatch(data,0),0);
    expect(held.verdict).toMatchObject({status:"hold",before:{complete:false,verified:false}});
    expect(held.book).toBeUndefined();
    expect(()=>study(fleet,{schedules:burstOrders(),finer:true})).toThrow(/128|256/);
  },30000);
});
