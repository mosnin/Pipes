import {z} from "zod";
import type {Assembly,Scope} from "../assemble";
import {address,BOUNDS,fail,parentOf,within} from "../format";
import {project} from "../projection";

export const maximum=(s:Scope)=>Math.max(s.definition.parts.length,320);
export const minimum=(s:Scope)=>Math.max(s.definition.parts.length,1);
const requests=z.strictObject({
  priority:z.enum(["checks","links","manual"]).default("checks"),
  budget:z.number().int().min(1).max(400).optional(),
  pin:z.array(address).max(BOUNDS.parts).default([]),
  fold:z.array(address).max(BOUNDS.parts).default([])
});
export type Request={priority:"checks"|"links"|"manual";budget:number;pin:string[];fold:string[]};
export type Level={
  scope:Scope;end:number;cost:number;checks:number;links:number;depth:number;parent:number;
  deepChecks:number;deepLinks:number;variables:number;
};

// Every scope occupies a contiguous preorder interval. Opening one replaces
// one system mark with its direct children. A unary scope therefore costs 0.
export function indexLevels(a:Assembly,s:Scope){
  const tree:Level[]=[],positions=new Map<string,number>();
  function visit(scope:Scope,depth:number,parent:number){
    const i=tree.length;
    positions.set(scope.path,i);
    const direct=scope.definition.parts.length;
    const item={scope,end:0,cost:Math.max(0,direct-(i===0?0:1)),checks:0,links:0,depth,parent,
      deepChecks:0,deepLinks:0,variables:direct-scope.children.size};
    tree.push(item);
    for(const child of scope.children.values())visit(child,depth+1,i);
    item.end=tree.length;
  }
  visit(s,0,-1);
  for(const m of a.goals){
    const pos=positions.get(parentOf(m.variable));
    if(pos!==undefined)tree[pos].checks++;
  }
  // Count connection definitions including inferred formula dependencies.
  // Shared-stock references are drawn, but are not extra definitions.
  for(const w of a.wires){
    const pos=positions.get(w.scope);
    if(pos!==undefined&&!w.shared)tree[pos].links++;
  }
  for(let i=tree.length-1;i>=0;i--){
    const row=tree[i];
    row.deepChecks+=row.checks;
    row.deepLinks+=row.links;
    if(i>0){
      const up=tree[row.parent];
      up.deepChecks+=row.deepChecks;
      up.deepLinks+=row.deepLinks;
      up.variables+=row.variables;
    }
  }
  return {a,s,tree,positions};
}
export type Index=ReturnType<typeof indexLevels>;

export function directPins(index:Index,pins:string[]){
  const {a,s,positions,tree}=index;
  const required=new Set<number>([0]);
  for(const pin of pins){
    const p=positions.get(a.variables.get(pin)?.owner??pin);
    if(p===undefined||pin===s.path||!tree[p].scope.definition.parts.length)
      fail("Pin a part or nonempty subsystem below this boundary.");
    let i=p;
    while(!required.has(i)){
      required.add(i);
      i=tree[i].parent;
    }
  }
  return required;
}

export function constraints(index:Index,input:unknown){
  const {positions,tree,s}=index;
  const typed=requests.safeParse(input);
  if(!typed.success)fail("Check the point limit, priority and part addresses.");
  const {pin,fold,priority}=typed.data;
  if(new Set(pin).size!==pin.length||new Set(fold).size!==fold.length)fail("Use each address once.");
  const required=directPins(index,pin);
  const closed=new Set<number>();
  for(const id of fold){
    const i=positions.get(id);
    if(!i)fail("Fold a system below this boundary.");
    if(required.has(i))fail("A folded system contains a pin. Unpin the branch first.");
    closed.add(i);
  }
  const minimumCost=Array.from(required).reduce((n,i)=>n+tree[i].cost,0);
  const cap=maximum(s);
  if(minimumCost>cap)fail("These pins need "+minimumCost+" points. Enter a smaller boundary or remove a pin.");
  const budget=typed.data.budget??Math.max(minimumCost,24);
  if(budget<minimumCost||budget>cap)fail("Use a point limit between "+Math.max(minimumCost,1)+" and "+cap+".");
  const request:Request={budget,priority,pin,fold};
  return {required,closed,minimumCost,request};
}

// Depth-first tree knapsack (Cho & Shaw, 1997). At each preorder entry
// either pay its incremental cost, or skip the entire subtree. The suffix
// optimum is independent of preceding branches. Infeasible suffixes are
// negative infinity, so an unpinned branch cannot displace a later pin.
function plan(index:Index,input:unknown){
  const {required,closed,minimumCost,request}=constraints(index,input);
  const {priority,budget}=request;
  const {tree}=index,n=tree.length;
  const stride=budget-tree[0].cost+1;
  const dp=new Float64Array((n+1)*stride);
  const decision=new Uint8Array(n*stride);
  const linksFirst=priority==="links";
  const radix=1+(linksFirst?tree[0].deepChecks:tree[0].deepLinks);
  // Scores are lexicographic. Count checks or locally declared links
  // first, then the other criterion, then expanded systems. The validated
  // model bounds keep every score exactly representable as an integer.
  for(let i=n-1;i>=1;i--){
    const row=tree[i],forced=required.has(i);
    const possible=!closed.has(i)&&row.scope.definition.parts.length>0&&(forced||priority!=="manual");
    const points=(linksFirst?row.links*radix+row.checks:row.checks*radix+row.links)*(n+1)+1;
    const offset=i*stride;
    for(let j=0;j<stride;j++){
      const skip=forced?-Infinity:dp[row.end*stride+j];
      const take=possible&&j>=row.cost?points+dp[offset+stride+j-row.cost]:-Infinity;
      if(take>=skip&&take!==-Infinity){
        dp[offset+j]=take;
        decision[offset+j]=1;
      }else dp[offset+j]=skip;
    }
  }
  return (limit=budget)=>{
    if(limit>budget||limit<minimumCost)fail("Limit outside the computed range.");
    const opened=new Set<string>([tree[0].scope.path]);
    let room=limit-tree[0].cost;
    let checks=tree[0].checks,links=tree[0].links;
    for(let i=1;i<n;){
      const row=tree[i];
      if(decision[i*stride+room]){
        opened.add(row.scope.path);
        room-=row.cost;
        checks+=row.checks;links+=row.links;
        i++;
      }else i=row.end;
    }
    return {request:{...request,budget:limit},opened,minimumCost,checks,links,used:limit-room};
  };
}

export function allocate(index:Index,input:unknown){
  return plan(index,input)();
}

export function profile(index:Index,result:ReturnType<typeof allocate>,offset:number,limit:number){
  const start=Math.max(1,result.minimumCost),total=maximum(index.s)-start+1;
  const stop=Math.min(total,offset+limit);
  const items:number[][]=[];
  if(stop>offset){
    const optimum=plan(index,{...result.request,budget:start+stop-1});
    for(let i=offset;i<stop;i++){
      const p=optimum(start+i);
      items.push([start+i,p.used,p.checks,p.links,p.opened.size-1]);
    }
  }
  return {columns:["limit","used","checks","definitions","expanded"],items,total,
    next:stop<total?stop:undefined};
}

export function resolveLevels(index:Index,input:unknown){
  const solution=allocate(index,input);
  const {a,s,tree}=index;
  const layer=project(a,s,BOUNDS.depth+1,solution.request.budget,solution.opened);
  if(layer.marks.length!==solution.used)fail("Point count disagrees with the tree allocation.");
  const active=new Set(layer.traces.flatMap(t=>t.wires));
  const hidden=new Map<string,number>();
  let shown=0,internal=0,boundary=0,elsewhere=0;
  for(const w of a.wires){
    if(active.has(w)){shown++;continue;}
    const u=layer.visible.get(w.source)??(w.local&&layer.visible.get(w.local.source));
    const v=layer.visible.get(w.target)??(w.local&&layer.visible.get(w.local.target));
    if(u&&u===v&&a.scopes.has(u)&&within(w.scope,u)){
      internal++;
      hidden.set(u,(hidden.get(u)??0)+1);
    }else if(u||v)boundary++;
    else elsewhere++;
  }
  const totals={points:layer.marks.length,variables:tree[0].variables,branches:tree.length-1,
    expanded:solution.opened.size-1,folded:layer.marks.filter(m=>m.collapsed).length,
    checks:solution.checks,allChecks:tree[0].deepChecks,definitions:solution.links,allDefinitions:tree[0].deepLinks,
    bundles:layer.traces.length,shown,internal,boundary,elsewhere};
  return {...solution,layer,hidden,totals};
}
export type View=ReturnType<typeof resolveLevels>;
