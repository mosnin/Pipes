import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {checkedJson} from "../rule";
import type {Project} from "../runtime";
import type {roundState} from "./round";

// The reference is stable while this round remains unchanged, even if
// another team in the parent project is still writing receipts. Revision
// and status belong to the snapshot and are compared separately.
type State=ReturnType<typeof roundState>;
export async function snapshot(p:Project,state:State){
  const content={format:"fabric1.signal-round.v1",project:p.id,version:p.version,...state};
  const reference="fra_"+await sha256Hex(canonicalJson(content));
  return {...content,rev:p.rev,status:p.state,reference};
}
export async function matchSnapshot(p:Project,state:State,text:string){
  const local=checkedJson(text);
  const row=await snapshot(p,state);
  if(state.records==="conflict")return "conflict";
  if(canonicalJson(local)===canonicalJson(row))return "matched";
  if(!local||Array.isArray(local)||typeof local!=="object")return "different";
  const {rev,status,...body}=local as Record<string,unknown>;
  if(!Number.isSafeInteger(rev)||(rev as number)<0||(rev as number)>=p.rev||
    typeof status!=="string"||!["running","paused","completed","failed","canceled"].includes(status))return "different";
  return canonicalJson({...body,rev:p.rev,status:p.state})===canonicalJson(row)?"same-round":"different";
}
