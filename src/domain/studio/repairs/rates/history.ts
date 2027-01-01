import type {Log,Totals} from "../../../../../integrations/fabric1/clocks.mjs";

// Display bins only. Estimation always uses the original exit times.
// Endpoints are integer milliseconds, so the two sides partition all
// exposure even when the review split is off grid.
export function history(log:Log,member:number|null=null){
  const {duration,split,initial,changes}=log;
  if(member!==null&&(!Number.isInteger(member)||member<0||member>=initial.length))throw Error("Choose one cause.");
  const limit=Math.min(duration,90);
  const k=Math.min(split,limit-1,Math.max(limit-(duration-split),1,Math.round(limit*split/duration)));
  const x=Array.from({length:limit+1},(_,i)=>i<=k?Math.floor(i*split/k):
    split+Math.floor((i-k)*(duration-split)/(limit-k)));
  const bins=x.slice(0,-1).map((from,i)=>({from,to:x[i+1],test:from>=split,values:[0,0,0,0,0,0] as Totals}));
  const status=initial.split(""),last=status.map(()=>0),pos=last.slice();
  const include=(i:number)=>member===null||member===i;
  function advance(i:number,t:number){
    const column="UQR?".indexOf(status[i]);
    while(last[i]<t){
      const slot=bins[pos[i]],end=Math.min(slot.to,t);
      slot.values[column]+=end-last[i];
      last[i]=end;
      if(end===slot.to)pos[i]++;
    }
  }
  for(const [t,i,next] of changes){
    if(!include(i))continue;
    advance(i,t);
    const window=pos[i]===bins.length||bins[pos[i]].from===t?pos[i]-1:pos[i];
    const v=bins[window].values;
    if(status[i]==="U"&&(next==="Q"||next==="R"))v[4]++;
    if(status[i]==="R"&&next==="U")v[5]++;
    status[i]=next;
  }
  for(let i=0;i<status.length;i++)if(include(i))advance(i,duration);
  return {bins,split:k,members:member===null?initial.length:1};
}
