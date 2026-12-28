import type {Batch,StudyItem as Item} from "../../../../integrations/fabric1/batch.mjs";
import type {Report,Version,VersionInfo} from "../records";
import type {Limits} from "./assess";

export type Candidate={
  id:string;version:string;name:string;paths:{path:string;adapted:boolean}[];
  report?:string;state?:Version["state"];role:"assembly"|"module"|"library";
};
type Release=Pick<VersionInfo,"id"|"name"|"evaluationId"|"state">;

/** Group by immutable definition, not by label. Preserve every installation
 * to distinguish a repeated definition from a locally adapted occurrence. */
export function inventory(source:Version,report:Report,library:Release[]=[]):Candidate[] {
  if(source.id!==report.version)throw new Error("different_evidence");
  const byID=new Map(library.map(v=>[v.id,v]));
  const items=new Map<string,Candidate>();
  items.set(source.id,{id:"System",version:source.id,name:source.plan.name,paths:[],
    report:report.id,state:source.state,role:"assembly"});
  for(const f of source.hierarchy?.frames??[]){
    let item=items.get(f.version);
    if(!item){
      const v=byID.get(f.version);
      item={id:("S"+(items.size+1)+"_"+f.path.replaceAll(".","_")).slice(0,32),
        version:f.version,name:v?.name??f.original,paths:[],state:v?.state,role:"module",report:v?.evaluationId};
      items.set(f.version,item);
    }
    item.paths.push({path:f.path,adapted:!!f.adapted});
  }
  return [...items.values()];
}

export function librarySources(versions:Release[],reports:Pick<Report,"version"|"id">[]):Candidate[]{
  const latest=new Map(reports.slice().reverse().map(r=>[r.version,r.id]));
  return versions.map((v,i)=>({id:"Version"+(i+1),version:v.id,name:v.name,paths:[],
    report:v.evaluationId??latest.get(v.id),state:v.state,role:"library"}));
}
export function batchFrom(items:Candidate[],range:Limits,fresh=false):Batch {
  const tasks:Item[]=items.map(({id,version,report})=>
    report&&!fresh?{id,source:{version,report}}:
    {id,source:{version},options:{trials:256,seed:73231,objective:"balanced"}});
  return {format:"fabric1.study-batch.v1",mix:range.mix,shift:range.shift,items:tasks,
    comparisons:Math.max(range.comparisons??0,2*items.length)};
}
