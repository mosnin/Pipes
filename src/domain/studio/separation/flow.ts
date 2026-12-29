import {BOUNDS,fail} from "../format";

export type Line={rank:number;from:number;to:number};
type Network={adj:number[][];to:Int32Array;room:Int32Array};
export type Separator={crossing:number[];side:number[]};
export type Classification="always"|"sometimes"|"never";
export type Separation={
  pairs:ReturnType<typeof pairChecks>;
  routes:number[][];near:Separator;far:Separator;
  always:number[];sometimes:number[];never:number[];
  choose:(wire:number)=>{including?:Separator;omitting?:Separator};
};

function network(n:number,edges:readonly Line[],starts:number[],ends:number[]){
  if(!Number.isInteger(n)||n<1||n>BOUNDS.parts+1||edges.length>BOUNDS.links)fail("Check the size of the wire graph.");
  const adj:number[][]=Array.from({length:n+2},()=>[]);
  const to=new Int32Array(2*(edges.length+starts.length+ends.length));
  const room=new Int32Array(to.length);
  let i=0;
  function arc(a:number,b:number,units:number){
    adj[a].push(i);to[i]=b;room[i++]=units;
    adj[b].push(i);to[i++]=a;
  }
  function vertex(k:number){
    if(!Number.isInteger(k)||k<0||k>=n)fail("A wire endpoint is missing.");
    return k;
  }
  const ranks=new Set<number>();
  for(const e of edges){
    if(ranks.has(e.rank)||!Number.isInteger(e.rank)||e.rank<0||e.rank>=BOUNDS.links)fail("Choose distinct wire IDs from this revision.");
    ranks.add(e.rank);
    arc(vertex(e.from),vertex(e.to),1);
  }
  const terminals=new Set([...starts,...ends]);
  if(terminals.size!==starts.length+ends.length)fail("Use separate endpoints.");
  // A terminal tie is more expensive than removing every original wire.
  for(const u of starts)arc(n,vertex(u),edges.length+1);
  for(const u of ends)arc(vertex(u),n+1,edges.length+1);
  return {adj,to,room};
}

// Iterative blocking flows. Every augmenting path contains a unit-capacity
// real wire. Parallel and opposite wires retain distinct reverse arcs.
function maximize({adj,to,room}:Network,s:number,t:number){
  const depth=new Int32Array(adj.length),cursor=new Int32Array(adj.length);
  const q=new Int32Array(adj.length),steps=new Int32Array(adj.length);
  let count=0;
  for(;;){
    depth.fill(-1);depth[s]=0;q[0]=s;
    let end=1;
    for(let k=0;k<end;k++){
      const u=q[k];
      for(const a of adj[u])if(room[a]&&depth[to[a]]<0){
        depth[to[a]]=depth[u]+1;
        q[end++]=to[a];
      }
    }
    if(depth[t]===-1)return count;
    cursor.fill(0);
    let u=s,size=0;
    for(;;){
      if(u===t){
        while(size){
          const a=steps[--size];
          room[a]--;room[a^1]++;
        }
        count++;u=s;continue;
      }
      const list=adj[u];
      while(cursor[u]<list.length){
        const a=list[cursor[u]];
        if(room[a]&&depth[to[a]]===depth[u]+1)break;
        cursor[u]++;
      }
      if(cursor[u]===list.length){
        if(u===s)break;
        u=to[steps[--size]^1];cursor[u]++;
      }else{
        const a=list[cursor[u]];
        steps[size++]=a;
        u=to[a];
      }
    }
  }
}

function reachable({adj,to,room}:Network,initial:number[],reverse=false){
  const found=new Uint8Array(adj.length),queue=initial.slice();
  for(const u of queue)found[u]=1;
  for(let k=0;k<queue.length;k++){
    for(const a of adj[queue[k]])if(room[reverse?a^1:a]&&!found[to[a]]){
      found[to[a]]=1;queue.push(to[a]);
    }
  }
  return found;
}

// Kosaraju on the positive residual capacities, without JS recursion.
function components({adj,to,room}:Network){
  const seen=new Uint8Array(adj.length),next=new Int32Array(adj.length),order:number[]=[];
  for(let i=0;i<adj.length;i++){
    if(seen[i])continue;
    const stack=[i];seen[i]=1;
    while(stack.length){
      const v=stack[stack.length-1],list=adj[v];
      if(next[v]===list.length){order.push(v);stack.pop();continue;}
      const e=list[next[v]++],u=to[e];
      if(room[e]&&!seen[u]){seen[u]=1;stack.push(u);}
    }
  }
  const id=new Int32Array(adj.length).fill(-1);
  while(order.length){
    const first=order.pop()!;
    if(id[first]>=0)continue;
    const q=[first];id[first]=first;
    for(let k=0;k<q.length;k++)for(const e of adj[q[k]]){
      if(room[e^1]&&id[to[e]]===-1){id[to[e]]=first;q.push(to[e]);}
    }
  }
  return id;
}

// Remove positive s–t paths one at a time. Leftover circulations have
// no bearing on path packing. Never return the artificial terminal arcs.
function unpack({adj,to,room}:Network,s:number,t:number,edges:readonly Line[],value:number){
  const units=room.slice(),via=new Int32Array(adj.length);
  const queue=new Int32Array(adj.length),paths:number[][]=[];
  for(let k=0;k<value;k++){
    via.fill(-1);via[s]=-2;queue[0]=s;
    let end=1;
    for(let j=0;j<end&&via[t]===-1;j++){
      for(const a of adj[queue[j]]){
        if((a&1)||units[a^1]===0||via[to[a]]!==-1)continue;
        via[to[a]]=a;queue[end++]=to[a];
      }
    }
    if(via[t]===-1)fail("Could not recover an independent route.");
    const ranks:number[]=[];
    for(let v=t;v!==s;){
      const a=via[v];
      if(a<2*edges.length)ranks.push(edges[a>>1].rank);
      units[a^1]--;v=to[a^1];
    }
    paths.push(ranks.reverse());
  }
  return paths;
}

// Deleting a wire in no minimum cut preserves the flow value. If it
// carried flow, reroute that unit along a residual path from tail to head.
// Existence follows by subtracting a maximum flow avoiding that wire:
// the difference is a circulation containing its reverse. This needs one
// graph search, not another maximum-flow solve.
function without(net:Network,pos:number):Network{
  const {adj,to}=net,room=net.room.slice(),id=2*pos;
  const used=room[id+1]>0;
  room[id]=0;room[id+1]=0;
  if(!used)return {adj,to,room};
  const s=to[id+1],t=to[id],via=new Int32Array(adj.length).fill(-1);
  via[s]=-2;
  const queue=[s];
  for(let i=0;i<queue.length&&via[t]===-1;i++)for(const a of adj[queue[i]]){
    if(room[a]&&via[to[a]]===-1){via[to[a]]=a;queue.push(to[a]);}
  }
  if(via[t]===-1)fail("Could not restore the certified flow after one outage.");
  for(let u=t;u!==s;){
    const a=via[u];room[a]--;room[a^1]++;u=to[a^1];
  }
  return {adj,to,room};
}

export type PairRow={rank:number;count:number;first?:number};

/** Only a pair touching a packed path can reduce the packing. Assign a
 * pair to the first such wire in traversal order for disjoint pages. */
function pairChecks(net:Network,n:number,edges:readonly Line[],never:number[],routes:number[][]){
  const neutral=new Set(never);
  const pivots=routes.flat().filter(rank=>neutral.has(rank));
  const order=new Map(pivots.map((rank,i)=>[rank,i]));
  const position=new Map(edges.map((e,i)=>[e.rank,i]));
  function partners(rank:number){
    if(!neutral.has(rank))fail("Choose an active wire in no minimum cut.");
    const next=without(net,position.get(rank)!);
    const left=reachable(next,[n]),right=reachable(next,[n+1],true),ids=components(next);
    const matches:number[]=[];
    for(let i=0;i<edges.length;i++){
      const e=edges[i];
      if(e.rank!==rank&&neutral.has(e.rank)&&!next.room[2*i]&&
        !right[e.from]&&!left[e.to]&&ids[e.from]!==ids[e.to])matches.push(e.rank);
    }
    return matches;
  }
  function row(rank:number):PairRow{
    const i=order.get(rank)??fail("Choose one wire on a packed route.");
    const matches=partners(rank).filter(other=>(order.get(other)??Infinity)>i);
    return {rank,count:matches.length,first:matches[0]};
  }
  return {pivots,partners,row};
}

/** Exact unit wire connectivity. Every minimum cut is the boundary of a
 * residual-closed side containing the source but excluding the sink.
 * For a saturated u→v there is already a residual v→u. Forcing u in
 * can therefore force v in only if v was forced already or u,v share an SCC. */
export function separate(n:number,edges:readonly Line[],starts:number[],ends:number[]):Separation{
  const net=network(n,edges,starts,ends);
  const value=maximize(net,n,n+1);
  const left=reachable(net,[n]),right=reachable(net,[n+1],true);
  const part=components(net);
  function boundary(mask:Uint8Array,reverse=false):Separator{
    const side:number[]=[],crossing:number[]=[];
    const inside=(i:number)=>Boolean(mask[i])!==reverse;
    for(let i=0;i<n;i++)if(inside(i))side.push(i);
    for(const e of edges)if(inside(e.from)&&!inside(e.to))crossing.push(e.rank);
    if(!inside(n)||inside(n+1)||crossing.length!==value)fail("The route count and separator disagree.");
    return {side,crossing};
  }
  const near=boundary(left),far=boundary(right,true);
  const always:number[]=[],sometimes:number[]=[],never:number[]=[];
  for(let i=0;i<edges.length;i++){
    const {from:u,to:v,rank}=edges[i];
    if(left[u]&&right[v])always.push(rank);
    else if(!net.room[i*2]&&!right[u]&&!left[v]&&part[u]!==part[v])sometimes.push(rank);
    else never.push(rank);
  }
  function choose(wire:number){
    const e=edges.find(e=>e.rank===wire)??fail("Choose an active wire from this study.");
    const including=never.includes(wire)?undefined:boundary(reachable(net,[n,e.from]));
    const omitting=always.includes(wire)?undefined:near.crossing.includes(wire)?far:near;
    if(including&&!including.crossing.includes(wire)||omitting?.crossing.includes(wire))fail("Could not certify the chosen wire.");
    return {including,omitting};
  }
  const routes=unpack(net,n,n+1,edges,value);
  return {routes,near,far,always,sometimes,never,choose,pairs:pairChecks(net,n,edges,never,routes)};
}

/** A simple independent lower and upper bound check, with no residual
 * graph or optimizer assumptions. Disjoint paths force distinct removals.
 * The supplied cut must block every route between the two terminal sets. */
export function verifySeparation(edges:readonly Line[],starts:number[],ends:number[],routes:number[][],cut:Separator){
  const wires=new Map(edges.map(e=>[e.rank,e]));
  const used=new Set<number>(),side=new Set(cut.side),src=new Set(starts),dst=new Set(ends);
  if(wires.size!==edges.length||starts.some(n=>!side.has(n))||ends.some(n=>side.has(n)))return false;
  const expected=edges.filter(e=>side.has(e.from)&&!side.has(e.to));
  if(expected.length!==routes.length||cut.crossing.length!==routes.length)return false;
  const removed=new Set(cut.crossing);
  if(expected.some(e=>!removed.has(e.rank)))return false;
  for(const path of routes){
    if(!path.length)return false;
    const vertices=new Set<number>();
    let here:number|undefined;
    for(const rank of path){
      const e=wires.get(rank);
      if(!e||used.has(rank)||vertices.has(e.to))return false;
      if(here===undefined){
        if(!src.has(e.from)||e.from===e.to)return false;
        vertices.add(e.from);
      }else if(here!==e.from)return false;
      vertices.add(e.to);used.add(rank);here=e.to;
    }
    if(here===undefined||!dst.has(here))return false;
  }
  return true;
}
