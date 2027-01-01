import type {Offer} from "./local";

export type Menu = { first:number; last:number; offers:Offer[] };
export type Selected={start:number;offer:number};
export type Point = {
  peak:number;end:number;count:bigint;load:number[];pick:Selected[];
};
export type Meter={checked:number;comparisons:number;widest:number};
export const SEARCH_LIMITS={checked:80_000,comparisons:1_600_000,widest:4_096};
const empty=():Point=>({count:BigInt(1),peak:0,end:0,load:[],pick:[]});

function add(left:Point,i:number,offer:Offer,selected:Selected) {
  const {reserve,orders}=offer;
  const at=selected.start-1,end=Math.max(left.end,at+reserve.length);
  const load=left.load.slice(),pick=left.pick.slice();
  while(load.length<end)load.push(0);
  let peak=left.peak;
  for(let k=0;k<reserve.length;k++){
    load[k+at]+=reserve[k];
    peak=Math.max(peak,load[k+at]);
  }
  pick[i]=selected;
  return {peak,end,count:left.count*BigInt(orders.length),load,pick};
}

export function baseline(rows:Menu[]) {
  return rows.reduce((prev,row,i)=>add(prev,i,row.offers[0],{offer:0,start:row.first}),empty());
}

// A peak by itself cannot decide dominance while future cells still
// overlap this one. Keep every resource dimension they might touch.
// Earlier slots can be forgotten once their maximum is recorded.
function covers(a:Point,b:Point,from:number) {
  if(a.peak>b.peak||a.end>b.end||a.count<b.count)return false;
  for(let t=from;t<a.end;t++) if(a.load[t]>b.load[t])return false;
  return true;
}

/** Enumerate the exact tradeoffs between peak, completion and number
 * of admissible joint orders. For each tied triple return one witness.
 * The budget is a work bound, independent of host speed. Hitting it
 * invalidates optimality and produces no partial recommendation. */
export function frontier(rows:Menu[],limits=SEARCH_LIMITS) {
  const order=rows.map((_,i)=>i).sort((i,j)=>rows[i].first-rows[j].first||i-j);
  const meter:Meter={checked:0,comparisons:0,widest:1};
  const stopped=()=>({complete:false,meter,points:[] as Point[]});
  let before=[empty()];
  for(let n=0;n<order.length;n++) {
    const i=order[n],menu=rows[i],after:Point[]=[];
    const from=n+1<order.length?rows[order[n+1]].first-1:Infinity;
    for(const left of before)for(let start=menu.first;start<=menu.last;start++) {
      candidate: for(let offer=0;offer<menu.offers.length;offer++) {
        if(meter.checked>=limits.checked)return stopped();
        meter.checked++;
        const point=add(left,i,menu.offers[offer],{offer,start});
        for(let j=after.length-1;j>=0;j--) {
          if(meter.comparisons>=limits.comparisons)return stopped();
          meter.comparisons++;
          const other=after[j];
          if(covers(other,point,from))continue candidate;
          if(covers(point,other,from))after.splice(j,1);
        }
        if(after.length>=limits.widest)return stopped();
        after.push(point);
        meter.widest=Math.max(meter.widest,after.length);
      }
    }
    before=after;
  }
  // Preserve the largest viable language. Prefer earlier completion,
  // then less capacity, for two assignments admitting equally many orders.
  const points=before.sort((a,b)=>a.count===b.count?a.end-b.end||a.peak-b.peak:a.count>b.count?-1:1);
  return {complete:true,meter,points};
}
