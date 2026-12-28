import { fail } from "../format";

export const zero=BigInt(0);
export type Arc={u:number;v:number;cap:bigint};
export type Bound={allocation:bigint[];side:Uint8Array;value:bigint};
export type Meter={remaining:number};
export const SOURCE=0,SINK=1;

/** Solve one outlet objective, then allow the remaining outlets and
 * finish routing every marked input. Reverse arcs at the terminal cannot
 * be used. The cut between the two phases bounds the original objective.
 * All capacities are exact integers in a common binary unit. */
export function maximize(nodes:number,arcs:readonly Arc[],marked:Uint8Array,score:Uint8Array,meter:Meter):Bound{
  const adj:number[][]=Array.from({length:nodes},()=>[]);
  const end=new Int32Array(2*arcs.length);
  const room=Array<bigint>(2*arcs.length).fill(zero);
  let supply=zero;
  for(let i=0;i<arcs.length;i++){
    const {u,v,cap}=arcs[i],j=2*i;
    end[j]=v;end[j+1]=u;
    adj[u].push(j);adj[v].push(j+1);
    if(u===SOURCE&&!marked[i]||v===SINK&&!score[i])continue;
    room[j]=cap;
    if(u===SOURCE)supply+=cap;
  }
  let scanned=0;
  function charge(){
    if(++scanned>meter.remaining)fail("Tracing reached its work limit. Shorten the interval or select fewer stores.");
  }
  // FIFO push-relabel with exact reverse distances. Recompute both
  // reachable distances and return distances for stranded excess.
  const queue=new Int32Array(nodes),height=new Int32Array(nodes),cursor=new Int32Array(nodes);
  const excess=Array<bigint>(nodes).fill(zero);
  let since=0;
  function label(){
    const far=nodes*2;
    height.fill(far);cursor.fill(0);
    height[SINK]=0;height[SOURCE]=nodes;
    for(const start of [SINK,SOURCE]){
      let back=1;
      queue[0]=start;
      for(let k=0;k<back;k++){
        const u=queue[k];
        for(const j of adj[u]){
          charge();
          const v=end[j];
          if(height[v]!==far||room[j^1]===zero)continue;
          height[v]=height[u]+1;queue[back++]=v;
        }
      }
    }
    since=scanned;
  }
  function route(){
    const ready:number[]=[];
    const waiting=new Uint8Array(nodes);
    function push(u:number,j:number,d:bigint){
      const v=end[j];
      room[j]-=d;room[j^1]+=d;
      excess[u]-=d;excess[v]+=d;
      if(v>1&&!waiting[v]&&excess[v]>zero){
        waiting[v]=1;ready.push(v);
      }
    }
    for(const j of adj[SOURCE]){
      charge();
      if(room[j]>zero)push(SOURCE,j,room[j]);
    }
    label();
    for(let pos=0;pos<ready.length;pos++){
      if(scanned-since>Math.max(1024,arcs.length*6))label();
      const u=ready[pos],list=adj[u];
      while(excess[u]>zero){
        if(cursor[u]===list.length){
          let h=nodes*2;
          for(const j of list){
            charge();if(room[j]>zero)h=Math.min(h,height[end[j]]);
          }
          if(h===nodes*2)fail("Could not route a residual transfer.");
          height[u]=h+1;cursor[u]=0;
          continue;
        }
        const j=list[cursor[u]];
        charge();
        if(room[j]>zero&&height[u]===height[end[j]]+1)push(u,j,room[j]<excess[u]?room[j]:excess[u]);
        else cursor[u]++;
      }
      waiting[u]=0;
      if(pos>=2*nodes){ready.splice(0,pos+1);pos=-1;}
    }
  }
  route();
  const value=excess[SINK];
  const side=new Uint8Array(nodes);
  let back=1;queue[0]=SOURCE;side[SOURCE]=1;
  for(let k=0;k<back;k++){
    for(const j of adj[queue[k]]){
      charge();
      if(room[j]===zero||side[end[j]])continue;
      queue[back++]=end[j];side[end[j]]=1;
    }
  }
  if(side[SINK])fail("Could not certify the outlet limit.");
  if(value!==supply){
    for(let i=0;i<arcs.length;i++)if(arcs[i].v===SINK&&!score[i])room[i*2]=arcs[i].cap;
    route();
  }
  if(excess[SINK]!==supply)fail("The ledger could not account for every selected input.");
  meter.remaining-=scanned;
  return {value,allocation:arcs.map((_,i)=>room[2*i+1]),side};
}

/** Independently check a feasible marking on every edge, local
 * conservation at every store-time and a cut of equal capacity.
 * Negative objectives are handled by scoring the complementary outlets. */
export function verify(nodes:number,arcs:readonly Arc[],marked:Uint8Array,score:Uint8Array,b:Bound){
  const {value,allocation,side}=b;
  if(value<zero||side.length!==nodes||side[SOURCE]!==1||side[SINK]!==0||
    arcs.length!==allocation.length||marked.length!==arcs.length||score.length!==arcs.length)return false;
  const balance=Array<bigint>(nodes).fill(zero);
  let sent=zero,capacity=zero;
  for(let i=0;i<arcs.length;i++){
    const {u,v,cap}=arcs[i],x=allocation[i];
    if(typeof x!=="bigint"||x<zero||x>cap||side[u]>1||side[v]>1)return false;
    if(u===SOURCE&&x!==(marked[i]?cap:zero))return false;
    balance[u]-=x;balance[v]+=x;
    if(v===SINK&&score[i])sent+=x;
    if(side[u]&&!side[v]&&(u!==SOURCE||marked[i])&&(v!==SINK||score[i]))capacity+=cap;
  }
  return balance.slice(2).every(x=>x===zero)&&sent===value&&capacity===sent;
}
