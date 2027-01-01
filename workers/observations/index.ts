// Private service binding. The bucket belongs to exactly one organization.
// No object names, URLs, credentials or performer instructions come from the
// operator's task text. The only lookup is the record for this project slot.
import {z} from "zod";
import {requestSchema,receipt} from "../../src/domain/cloud/measurement";
import {checkedJson} from "../../src/domain/cloud/rule";
import {readJson,Stop} from "../fleet/transport";

type Trials={
  get:(key:string)=>Promise<{version:string;size:number;text:()=>Promise<string>}|null>
};
type Env={TRIALS:Trials};
const expected=requestSchema.omit({ticket:true}).extend({
  project:z.string().regex(/^prj_[a-f0-9]{32}$/),task:z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/)
});
export const storedTrial=z.strictObject({
  format:z.literal("fabric1.trial.v1"),request:expected,
  trial:receipt.shape.trial,value:receipt.shape.value
});
const response=(body:unknown,status=200)=>Response.json(body,{
  status,headers:{"cache-control":"no-store","x-content-type-options":"nosniff"}
});
export async function observe(request:Request,{TRIALS}:Env) {
  if(request.method!=="POST" || request.url!=="https://evidence.internal/v1/read")return response({},404);
  try {
    const parsed=requestSchema.safeParse(await readJson(request,65536,checkedJson));
    if(!parsed.success)return response({},400);
    const {ticket,...conditions}=parsed.data;
    const [project,task]=ticket.split(".");
    const object=await TRIALS.get("projects/"+project+"/"+task+".json");
    if(!object || object.size>65536)return response({},404);
    const data=storedTrial.safeParse(checkedJson(await object.text()));
    if(!data.success)return response({},409);
    const {request:r,trial,value}=data.data;
    const {settings,...given}=r;
    const {settings:control,...wanted}=expected.parse({...conditions,project,task});
    if(JSON.stringify(given)!==JSON.stringify(wanted) ||
        Object.keys(control).length!==Object.keys(settings).length ||
        Object.entries(control).some(([k,x])=>!Object.hasOwn(settings,k)||settings[k]!==x))return response({},409);
    const record=receipt.parse({
      ticket,trial,value,unit:r.unit,timeUnit:r.timeUnit,at:r.at,evidence:"r2."+object.version
    });
    return response(record);
  }catch(error){return response({},error instanceof Stop?error.status:503);}
}

const service={fetch:observe};
export default service;
