import {z} from "zod";
import {checkedJson} from "../../src/domain/cloud/rule";
import {retentionReceipt} from "../../src/domain/cloud/turn-decision";
import {turnReceipt} from "../../src/domain/cloud/turn-policy";
import {bytes,Stop,type Env} from "./transport";
import type {Packet,Receipt} from "./perform";

const project=z.string().regex(/^prj_[a-f0-9]{32}$/);
const task=z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,47}$/);
const turn=z.number().int().min(1).max(12);
const kept=z.number().int().min(1).max(64);
const unit=z.string().regex(/^[a-z][a-z_]{0,31}$/);
const source=z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);
const entry=z.strictObject({lane:turnReceipt.shape.lane,source,batch:turn,commands:kept,kept});
const request=z.strictObject({
  ticket:z.string().regex(/^prj_[a-f0-9]{32}\.[A-Za-z][A-Za-z0-9_-]{0,47}\.[1-4]$/),
  turn,slots:turn,owner:z.enum(["fixed","outside","dispatcher"]),at:z.number(),unit,
  prefix:z.string().regex(/^[ABCD]{0,11}$/),kept,choices:z.array(entry).min(1).max(4)
}).refine(q=>q.prefix.length===q.turn-1 && q.turn<=q.slots &&
  (q.owner!=="fixed"||q.choices.length===1) && (q.owner!=="outside"||q.choices.length>=2) &&
  q.choices.every((c,i)=>(i===0||q.choices[i-1].lane<c.lane) &&
    (q.owner!=="outside" || c.lane===i) && c.batch===1+[...q.prefix].filter(x=>x==="ABCD"[c.lane]).length) &&
  new Set(q.choices.map(c=>c.source)).size===q.choices.length &&
  q.choices.reduce((total,c)=>total+c.kept,0)===q.kept);

export const outsideRecord=z.strictObject({
  format:z.literal("fabric1.request.v1"),project,task,turn,at:z.number(),unit,source
});

export function turnMode(env:Env) {
  const mode=env.TURN_MODE;
  if(mode===undefined&&!env.TURN_INPUTS)return false;
  if(!((mode==="dispatch"&&!env.TURN_INPUTS&&env.FLEET_ROLE==="Dispatcher")||
       (mode==="intake"&&!!env.TURN_INPUTS&&env.FLEET_ROLE==="Intake"))||
      env.PERFORMER||env.OBSERVATIONS||env.OPENAI_API_KEY||env.OPENAI_MODEL)
    throw new Stop("separate_turn_worker",503);
  return true;
}

/** No model or free-text performer. Only the intake credential has a
 * bucket binding. Project text cannot name a bucket, path or URL. */
export async function handleTurn(env:Env,work:Packet,id:string,max:number):Promise<Receipt>{
  const refuse=(result:string):Receipt=>({success:false,result,costMicros:0});
  const missing=()=>refuse("No matching independent request. Check the record before retrying.");
  const parsed=request.safeParse(work.turn);
  const timeout=Math.min(15_000,work.until-Date.now()-30_000);
  if(!turnMode(env)||!parsed.success||parsed.data.ticket!==id||timeout<1000||
     work.role!==env.FLEET_ROLE||work.effect!=="read"||work.routes||work.voteLimit||work.measurement!==undefined||
     bytes(JSON.stringify(parsed.data))>max||!work.skills.includes("record-policy-turn")||
     (parsed.data.owner==="dispatcher")!==(env.TURN_MODE==="dispatch"))
    return refuse("A matching turn assignment is required.");
  const q=parsed.data;
  const [job,slot,attempt]=q.ticket.split(".");
  if(slot!==work.taskId||Number(attempt)!==work.attempt)return refuse("The assignment does not match this lease.");
  async function run(){
    let lane:number,evidence:string;
    if(q.owner==="dispatcher"){
      // Stable tie break by lane in canonical order. The reference
      // identifies this exact decision and is reproducible from the log.
      const record=await retentionReceipt(q.ticket,q.prefix,q.choices.map(c=>[c.lane,c.kept]));
      lane=record.lane;
      evidence=record.evidence;
    }else{
      const object=await env.TURN_INPUTS!.get("projects/"+job+"/"+slot+".json");
      if(!object||object.size>4096||object.size<=0)return missing();
      const raw=await object.text();
      if(bytes(raw)>4096)return missing();
      const parsed=outsideRecord.safeParse(checkedJson(raw));
      if(!parsed.success)return missing();
      const r=parsed.data;
      if(r.project!==job||r.task!==slot||r.turn!==q.turn||r.at!==q.at||r.unit!==q.unit||
          !/^[A-Za-z0-9_-]{1,80}$/.test(object.version))return missing();
      const choice=q.choices.find(c=>c.source===r.source);
      if(!choice)return missing();
      lane=choice.lane;
      evidence="r2."+object.version;
    }
    const record=turnReceipt.parse({ticket:q.ticket,lane,evidence});
    return {success:true,result:JSON.stringify(record),costMicros:0};
  }
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    return await Promise.race([run(),new Promise<Receipt>(resolve=>{timer=setTimeout(()=>resolve(missing()),timeout);})]);
  }catch{return missing();}
  finally{if(timer)clearTimeout(timer);}
}
