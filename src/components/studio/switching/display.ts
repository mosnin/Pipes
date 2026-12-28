import type {Report} from "@/domain/studio/switching/assess";
import type {Trace} from "@/domain/studio/switching/trace";
import {saveFile} from "../controls";

export const fmt=(n:number,d=5)=>Math.abs(n)<1e-30?"0":String(+n.toPrecision(d));
export const stateName=(p:string)=>p.split(".").map(x=>x.slice(0,1).toUpperCase()+x.slice(1)).join(" / ");
export function csv(t:Trace,r:Report){
  const paths=r.states.map(s=>s.path);
  const rows=[["period","regime","time",...paths,...(t.guard?["guard_time",...paths.map(p=>"guard/"+p)]:[])].join(",")];
  for(let k=0;k<t.curve.rows.length;k++){
    const period=Math.max(0,Math.ceil(k/t.subdivisions)-1);
    const regime=t.curve.schedule[period%t.curve.schedule.length].mode;
    rows.push([period+1,r.modes[regime].id,t.curve.times[k],...t.curve.rows[k],
      ...(t.guard?[t.guard.times[k],...t.guard.rows[k]]:[])].join(","));
  }
  saveFile("handoffs.csv",rows.join("\n")+"\n","text/csv");
}
export const label={common:"Arbitrary switching",dwell:"Verified holds",fixed:"Fixed regime fails",cycle:"Growth on repeat",unresolved:"Inconclusive"};
export const color=(r:Report)=>r.energy?"ok":r.outcome==="unresolved"?"open":"bad";
