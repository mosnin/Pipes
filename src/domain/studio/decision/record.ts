import { z } from "zod";
import { type Assembly } from "../assemble";
import { fail } from "../format";
import { releaseId } from "../release";
import { position, readings, type History } from "./review";
import { type DecisionData, analyzeDecision, decisionSchema } from "./simulate";

export const measurementBytes=1_200_000;
const bundle=z.strictObject({format:z.literal("fabric1.decision.v1"),source:z.string().regex(/^fs_[0-9a-f]{64}$/),
  spec:decisionSchema,readings,synthetic:z.number().int().min(0).max(11).optional()});
export type RecordFile=z.output<typeof bundle>;
export type Session={data:DecisionData;history:History;synthetic?:number;imported?:boolean};

export async function exportDecision(a:Assembly,s:Session):Promise<RecordFile>{
  return {format:"fabric1.decision.v1",source:await releaseId(a.book),spec:s.data.spec,readings:s.history,synthetic:s.synthetic};
}

export async function loadDecision(a:Assembly,text:string){
  if(text.length>measurementBytes || new TextEncoder().encode(text).length>measurementBytes)fail("Use a measurement file up to 1.2 MB.");
  const parsed=bundle.safeParse(JSON.parse(text));
  if(!parsed.success)fail("Choose a Fabric1 measurement file.");
  if(await releaseId(a.book)!==parsed.data.source)fail("Open the exact source system before replaying this decision.");
  return parsed.data;
}

export function session(data:DecisionData,input?:RecordFile):Session {
  if(!input)return {data,history:[]};
  const {readings:history,synthetic}=input;
  if(JSON.stringify(input.spec)!==JSON.stringify(data.spec))fail("The plan changed before replay.");
  position(analyzeDecision(data),history);
  if(synthetic!==undefined && (synthetic>=data.spec.worlds.length || !history.length ||
    history.some(([i,v])=>data.signals[synthetic][i].fine!==v)))
    fail("The synthetic observations could not be reproduced.");
  return {data,history,synthetic,imported:true};
}
