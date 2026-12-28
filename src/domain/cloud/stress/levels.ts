import type {Batch,BatchResult} from "../../../../integrations/fabric1/batch.mjs";
import type {Candidate} from "./library";

/** This comparison uses the initial saved reports exclusively. A fresh
 * retest or an imported name cannot stand in for a pinned definition. */
export function compareLevels(catalog:Map<string,Candidate>,batch:Batch,result:BatchResult) {
  if(result.status!=="complete"||result.rows.length!==batch.items.length||!result.comparisons)return;
  const group=[...catalog.values()].filter(c=>c.role!=="library");
  if(group.length<2||group.length!==result.rows.length)return;
  const release=group.find(c=>c.role==="assembly");
  if(!release)return;
  const row=(c:Candidate)=>{
    const i=batch.items.findIndex(item=>"report" in item.source&&item.source.version===c.version&&
      c.report&&item.source.report===c.report);
    if(i<0)return;
    const r=result.rows[i];
    const f=r.result?.initial;
    if(r.id!==batch.items[i].id||!f||f.version!==c.version||f.report!==c.report||
      r.result?.comparisons!==result.comparisons||r.result?.confirmation||!["held","current","proposal"].includes(r.status))return;
    return {version:c.version,id:r.id,instances:c.paths.length,bound:f.proposed.bound,
      path:f.proposed.path,target:f.target,meets:f.proposed.bound>=f.target};
  };
  const assembly=row(release);
  if(!assembly)return;
  const modules=group.filter(c=>c.role==="module").map(row);
  if(modules.some(c=>!c))return;
  const met=modules.filter(c=>c?.meets).length;
  return {assembly,met,total:modules.length,instances:modules.reduce((n,c)=>n+(c?.instances??0),0),
    relationship:assembly.meets?met===modules.length?"both":"parent_only":
      met===modules.length?"modules_only":"neither"};
}
