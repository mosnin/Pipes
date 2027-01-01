import {canonicalJson} from "@/domain/runs/version";
import {fail} from "../format";
import {signal} from "./grid";
import {type Assessment,transferable} from "./study";

export function transfer(result:Assessment){
  if(!transferable(result))fail("Resolve all limits and stay within the Pro grid budget before exporting.");
  const {record,problem,cases,decision}=result;
  const {expected,...unsigned}=record;
  // Keep the exact canonical number spelling for continuous inputs. Only
  // bounded integers and strings enter the separate decision evidence.
  return JSON.stringify({format:"fabric1.choice.pro.v1",expected,
    review:canonicalJson(unsigned),evidence:{problem,cases,ledger:decision.ledger}});
}

export function rowsCSV({problem:p,decision:d}:Assessment){
  const lines=[["condition",...p.axes.map(a=>"condition."+a.name),"alternative","cost","unit",
    ...p.limits.map(k=>"limit."+k),"status","lower_regret","upper_regret","policy","chosen","fees","wait","total_regret"]];
  p.rows.forEach((row,i)=>{
    const path=d.ledger[i];
    const coordinates=p.axes.map((_,j)=>signal(p,i,j));
    p.alternatives.forEach((name,k)=>{
      const [price,...values]=row.values[name],o=d.rows[i].options[k],picked=path?.action===name;
      lines.push([i,...coordinates,name,price,p.unit,...values,o.state,o.best,o.worst,d.status,
        picked?1:0,picked?path.fee:null,picked?path.wait:null,picked?path.loss:null].map(x=>String(x??"")));
    });
  });
  // Only strict identifiers, integers and the known status names reach
  // this output. No user descriptions or expressions form a CSV cell.
  return lines.map(row=>row.join(",")).join("\r\n")+"\r\n";
}
