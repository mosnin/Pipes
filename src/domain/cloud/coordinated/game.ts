/** One complete, independently viable language per occurrence. Each
 * numeric order encodes only the suffix, earliest free turn first. */
export type Track={
  id:string;tasks:string[];orders:number[];fixed:number[];control:number[];
  amounts:number[];start:number;
};
export type Timing="prior"|"current";
export type Move={
  id:string;cell:number;turn:number;slot:number;wave:number;
  owner:"outside"|"fixed"|"dispatcher";
};
export type Edge={lane:number; load:number; token:number; next?:Node};
export type Node={
  k:number; used:number; kept:bigint; screened:bigint; choices:Map<number,Edge[]>; peaks:number[];
};
export type Complete={
  status:"fits"|"short";mode:Timing;capacity:number;tracks:Track[];moves:Move[];
  root:Node;end:number;states:number;transitions:number;
};
export type Study=Complete|{status:"incomplete";mode:Timing;states:number;transitions:number};
export const MAX_STATES=8192;
export const MAX_TRANSITIONS=49152;
const zero=BigInt(0),one=BigInt(1);

/** A wave of independent outside requests can run in parallel. All
 * decisions in one slot have an explicit order. They can observe earlier
 * decisions in that slot. No dispatcher sees a later slot. */
export function calendar(tracks:Track[],mode:Timing):Move[] {
  const rows=tracks.flatMap((c,cell)=>c.tasks.map((id,i):Move=>({
    id,cell,turn:i+1,slot:c.start+i,wave:0,
    owner:i<c.fixed.length?"fixed":c.control.includes(i+1)?"dispatcher":"outside"
  })));
  const stage=(row:Move)=>Number((row.owner==="dispatcher")===(mode==="current"));
  rows.sort((a,b)=>a.slot-b.slot||stage(a)-stage(b)||a.cell-b.cell);
  let wave=0;
  for(const [i,m] of rows.entries()){
    const prev=rows[i-1];
    if(!prev||m.slot!==prev.slot||prev.owner==="dispatcher"||m.owner==="dispatcher")wave++;
    m.wave=wave;
  }
  return rows;
}

/** Merge prefixes with identical right languages. An order suffix is
 * itself an integer below 64. Dividing by width removes the current
 * free digit. Fixed digits are supplied separately. */
function machine(c:Track) {
  const seen=new Map<string,number>();
  const choices:{lane:number;to:number}[][]=[];
  function build(i:number,orders:number[]):number {
    if(i===c.tasks.length)return -1;
    const key=i+"."+orders.join(",");
    const index=seen.get(key);
    if(index!==undefined)return index;
    const id=choices.length;
    seen.set(key,id);
    const branches:{lane:number;to:number}[]=[];
    choices.push(branches);
    if(i<c.fixed.length)branches.push({lane:c.fixed[i],to:build(i+1,orders)});
    else for(let lane=0;lane<c.amounts.length;lane++){
      const next=orders.filter(v=>v%c.amounts.length===lane).map(v=>Math.floor(v/c.amounts.length));
      if(next.length)branches.push({lane,to:build(i+1,next)});
    }
    return id;
  }
  build(0,c.orders);
  return choices;
}

/** Two occurrences may exchange identities for counting only when
 * their full languages, demands, clocks and decision rights agree.
 * In each slot, all members of a class have the same owner. Reordering
 * independent moves of that owner leaves the set of complete possible
 * tuples unchanged. For responses we allow every viable joint choice.
 * Identities remain fixed in tasks, reports, evidence and review. */
function classes(tracks:Track[],moves:Move[],reduce:boolean) {
  const types=new Map<string,number[]>();
  const groups=tracks.map(({id,orders,fixed,amounts,start,tasks,control},i)=>{
    const key=reduce?JSON.stringify([orders,fixed,amounts,start,tasks.length,control]):id;
    let group=types.get(key);
    if(!group)types.set(key,group=[]);
    group.push(i);
    return group;
  });
  const multi=[...types.values()].filter(g=>g.length>1);
  function signature(local:number[]){
    if(!multi.length)return local.join(".");
    const sorted=local.slice();
    for(const group of multi) {
      const states=group.map(i=>local[i]).sort((a,b)=>a-b);
      group.forEach((i,j)=>{sorted[i]=states[j];});
    }
    return sorted.join(".");
  }
  const peers=moves.map((m,k)=>moves.slice(k).filter(x=>x.slot===m.slot&&groups[x.cell]===groups[m.cell]).map(x=>x.cell));
  return {signature,peers};
}

/** Finite adversarial game. Screening only asks if a complete history
 * fits. A viable controller has to cover every future outside branch
 * at every retained prefix. These counts have different meanings. */
export function synthesize(tracks:Track[],capacity:number,mode:Timing,budget=MAX_STATES,reduce=true):Study {
  const moves=calendar(tracks,mode),tables=tracks.map(machine);
  const {signature,peers}=classes(tracks,moves,reduce);
  const end=moves.at(-1)!.slot;
  const positions=new Map<string,Node>();
  const done:Node={k:moves.length,used:0,kept:one,screened:one,choices:new Map(),peaks:Array(end).fill(0)};
  const stop=new Error("position limit");
  let transitions=0;
  function go(k:number,used:number,local:number[]):Node{
    if(k===moves.length)return done;
    const key=k+"/"+used+"/"+signature(local);
    const cached=positions.get(key);
    if(cached)return cached;
    if(positions.size>=budget)throw stop;
    const node:Node={k,used,kept:zero,screened:zero,choices:new Map(),peaks:Array(end).fill(0)};
    positions.set(key,node);
    const m=moves[k],c=m.cell,own=local[c];
    const same=moves[k+1]?.slot===m.slot;
    // A counted state may be reached by different permutations. Record
    // how to advance *each* concrete next occurrence. Count only once.
    // A token includes local depth, so completed turns cannot re-enter.
    for(const alt of peers[k]){
      const id=local[alt];
      if(node.choices.has(id))continue;
      const edges:Edge[]=[];
      node.choices.set(id,edges);
      let kept=zero,screened=zero,covered=true;
      local[alt]=own;
      for(const {lane,to} of tables[c][id]){
        if(transitions>=MAX_TRANSITIONS)throw stop;
        transitions++;
        const load=used+tracks[c].amounts[lane];
        local[c]=to;
        const next=load<=capacity?go(k+1,same?load:0,local):undefined;
        edges.push({lane,load,token:to,next});
        if(next) {
          screened+=next.screened;
          kept+=next.kept;
        }
        if(!next?.kept)covered=false;
      }
      local[c]=own;local[alt]=id;
      if(!covered && m.owner!=="dispatcher")kept=zero;
      if(alt===c){
        node.kept=kept;
        node.screened=screened;
        if(kept)for(const e of edges)if(e.next?.kept){
          for(let j=m.slot-1;j<end;j++)node.peaks[j]=Math.max(node.peaks[j],e.next.peaks[j]);
          node.peaks[m.slot-1]=Math.max(node.peaks[m.slot-1],e.load);
        }
      }else if(node.kept!==kept||node.screened!==screened)throw Error("Ordering changes a shared count.");
    }
    return node;
  }
  try {
    const root=go(0,0,tracks.map(()=>0));
    return {status:root.kept?"fits":"short",mode,capacity,tracks,moves,end,root,states:positions.size,transitions};
  }catch(e){
    if(e!==stop)throw e;
    return {status:"incomplete",mode,states:positions.size,transitions};
  }
}

/** Read the graph with the concrete identities in their original order. */
export function options(g:Complete,v:Node,local:number[]){
  if(v.k===g.moves.length)return [];
  const token=local[g.moves[v.k].cell];
  const edges=v.choices.get(token);
  if(!edges)throw Error("Missing transition for this occurrence.");
  return edges;
}
