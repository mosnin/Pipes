import { fail } from "../format";
import type { Calibration } from "./observations";

type Columns=Pick<Calibration,"channels"|"timeUnit">;
const identify=(batch:number,design:number)=>batch<design?"D"+(batch+1):"V"+(batch-design+1);

export function columns(c:Columns) {
  const label=(unit:string)=>unit.replace(/[\x00-\x1f%,"\[\]]/g,ch=>"%"+ch.charCodeAt(0).toString(16).padStart(2,"0"));
  return ["case","time["+label(c.timeUnit)+"]",...c.channels.map(v=>v.path+"["+label(v.unit)+"]")].join(",");
}

export function traceText(c:Calibration,design:number) {
  return [columns(c),...c.traces.flatMap((rows,k)=>
    rows.map(values=>[identify(k,design),...values].join(",")))].join("\n");
}

/** Deliberately narrow interchange. Literal headers are checked before
 * numbers. No expressions, formulas, quoting or automatic unit conversion. */
export function parseTraces(text:string,meta:Columns,design:number,reserved:number) {
  if(text.length>200000) fail("Use a smaller trace file.");
  if(!meta.channels.length) fail("Choose at least one signal.");
  const [head,...lines]=text.trim().replace(/^\uFEFF/,"").replaceAll("\t",",").split(/\r?\n/);
  if(head.split(",").map(x=>x.trim()).join(",")!==columns(meta))
    fail("The header must match the selected signals and units. Use the template.");
  const all=Array.from({length:design+reserved},()=>[] as number[][]);
  const keys=all.map((_,i)=>identify(i,design));
  for(const [i,line] of lines.entries()) {
    if(!line.trim()) continue;
    const [key,...cells]=line.split(",").map(x=>x.trim());
    const index=keys.indexOf(key);
    if(index<0) fail("Unknown case on line "+(i+2)+". Use "+keys.join(", ")+".");
    if(cells.length!==meta.channels.length+1 || cells.some(x=>
       !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(x) || !Number.isFinite(Number(x)))) {
      fail("Check line "+(i+2)+". Include a numeric time and one value per signal.");
    }
    if(all[index].length>=256) fail("Use at most 256 times in each trace.");
    all[index].push(cells.map(Number));
  }
  for(const [k,batch] of all.entries()) if(!batch.length) fail("Add a trace for "+keys[k]+".");
  return all;
}
