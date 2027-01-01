import { z } from "zod";
import type { Assembly } from "../assemble";
import { address, cycleGoals, eventCounter, fail, identifier, type Command, type Scenario } from "../format";
import { requiredScenarios } from "../requirements";
import { scenario } from "../scenario";

export const policySchema=z.strictObject({
  rule:address.optional(),cycle:cycleGoals.optional(),counter:eventCounter.optional(),
  preference:z.enum(["direct","preserve"]).default("preserve")
}).refine(p=>!!p.rule!==!!p.cycle,"Choose either a rule or a cycle.");
export type SchedulePolicy=z.output<typeof policySchema>;
const laneSchema=z.strictObject({source:identifier,batch:z.number().int().min(1).max(64)});
export const scheduleSchema=z.strictObject({
  lanes:z.array(laneSchema).min(2).max(4),slots:z.number().int().min(1).max(12),
  cadence:z.number().positive(),prefix:z.array(z.number().int().min(0).max(3)).max(12).default([]),
  ambient:identifier.optional(),required:requiredScenarios.optional(),
  reference:policySchema.optional(),candidate:policySchema.optional()
});
export type ScheduleSpec=z.output<typeof scheduleSchema>;
type Timed=Extract<Command,{at:number}>;
const bindings=(s:Scenario)=>s.couplings.map(c=>[c.machine,c.state,c.parameter,c.value]);
export const MAX_ORDERS=64;

/** Count exposure to an input, even when names, expectations or comments
 * change. The simulator resolves ties in declaration order. Timed stimuli
 * are compared on that clock. Keep conditional programs in source order. */
export function scheduleKey(a:Assembly,s:Scenario) {
  const {start,dt}=a.book.time,step=s.period??dt;
  const tick=(x:number)=>Math.ceil((x-start)/step-1e-8);
  const rows=s.commands.map(c=>{
    if("at" in c) return [tick(c.at),c.event];
    if("after" in c) return ["after",c.event,c.after.event,Math.ceil(c.after.delay/step-1e-8),!!c.after.each];
    const w=c.when;
    return ["when",c.event,w.path,w.op,w.threshold,tick(c.from??start),c.until??null,!!c.repeat];
  });
  if(s.commands.every(c=>"at" in c)) rows.sort((x,y)=>Number(x[0])-Number(y[0]));
  return JSON.stringify([step,bindings(s),rows]);
}

const grid=(x:number)=>{
  const k=Math.round(x);
  if(!Number.isSafeInteger(k) || Math.abs(k-x)>1e-8) fail("Align event times and spacing to the controller clock.");
  return k;
};
export type Order={index:number;lanes:number[];exercise:Scenario;overlap:string[]};
export type Family={orders:Order[];period:number;largest:number;overlap:number[];clock:number;conditional:boolean};

/** Enumerate a bounded product of choices. Each stream advances only on
 * its own turn. Preserve offsets inside the batch and the first lead time
 * of that stream, independently of how long other streams have waited. */
export function generateSchedules(a:Assembly,s:ScheduleSpec):Family {
  const {start,stop,dt}=a.book.time;
  const {lanes,slots,prefix}=s;
  if(prefix.length>slots || prefix.some(i=>i>=lanes.length)) fail("Give at most one valid stream per fixed slot.");
  const count=lanes.length**(slots-prefix.length);
  if(count>MAX_ORDERS) fail("This family has "+count+" orders. Fix more leading slots or reduce it to "+MAX_ORDERS+".");
  if(new Set(lanes.map(l=>l.source)).size!==lanes.length) fail("Use each source stream once.");
  const first=scenario(a,lanes[0].source),period=first.period??dt;
  const width=grid(s.cadence/period);
  if(width<1) fail("Leave at least one controller tick per slot.");
  const ambient=s.ambient ? scenario(a,s.ambient) : undefined;
  const coupled=JSON.stringify(bindings(first));
  function compatible(t:Scenario) {
    if(t.period!==first.period || JSON.stringify(bindings(t))!==coupled)
      fail("Match the sampling period and state bindings in "+t.id+" to "+first.id+".");
  }
  if(ambient) {
    if(lanes.some(l=>l.source===ambient.id)) fail("Choose a separate background scenario.");
    compatible(ambient);
  }
  const streams=lanes.map(({source,batch},i)=>{
    const t=scenario(a,source);
    compatible(t);
    const groups=prefix.filter(k=>k===i).length+slots-prefix.length;
    if(!t.commands.length || t.commands.length%batch) fail("Divide "+source+" into whole batches.");
    if(t.commands.length<groups*batch) fail(source+" needs "+groups+" batches of "+batch+" commands.");
    let prior=-1;
    const series=t.commands.map(c=>{
      if(!("at" in c)) fail("Use timed commands in "+source+". Keep sensors and triggers in the background.");
      const k=grid((c.at-start)/period);
      if(k<prior) fail("Order the commands in "+source+" by time.");
      prior=k;
      return {...c,tick:k};
    });
    const output:{offset:number;action:Timed}[][]=[];
    for(let j=0;j<groups;j++) {
      const part=series.slice(j*batch,(j+1)*batch);
      if(part.every(c=>c.expect==="observe")) fail("Require a fire or block in each batch of "+source+".");
      output.push(part.map(({tick,...action})=>{
        const offset=tick-part[0].tick+series[0].tick;
        if(offset>=width) fail("Widen the spacing to contain each batch from "+source+".");
        return {offset,action};
      }));
    }
    return output;
  });
  const prior=new Map<string,string[]>();
  for(const id of s.required??[]) {
    const key=scheduleKey(a,scenario(a,id));
    prior.set(key,[...(prior.get(key)??[]),id]);
  }
  const seen=new Set<string>();
  const orders:Order[]=[],overlap:number[]=[];
  let largest=0;
  for(let index=0;index<count;index++) {
    let word=index;
    const codes=[...prefix],used=lanes.map(()=>0);
    const commands=[...ambient?.commands??[]];
    for(let k=0;k<slots;k++) {
      if(k>=prefix.length) {codes.push(word%lanes.length);word=Math.floor(word/lanes.length);}
      const code=codes[k];
      for(const {offset,action} of streams[code][used[code]++]) {
        const tick=k*width+offset;
        if(tick>grid((stop-start)/period)) fail("Extend the model clock to cover the last batch.");
        const at=Math.min(stop,start+tick*period);
        commands.push({...action,at});
      }
    }
    if(commands.length>128) fail("Reduce the batch size or slots to keep each schedule within 128 commands.");
    largest=Math.max(largest,commands.length);
    const exercise:Scenario={id:"order_"+index,name:"Order "+index,commands,couplings:first.couplings,
      ...(first.period!==undefined?{period:first.period}:{}),
      note:"Streams in order · "+codes.map(c=>lanes[c].source).join(" · ")};
    const key=scheduleKey(a,exercise);
    if(seen.has(key)) fail("Two orders send the same commands. Choose distinct streams.");
    seen.add(key);
    const same=prior.get(key)??[];
    if(same.length) overlap.push(index);
    orders.push({index,lanes:codes,exercise,overlap:same});
  }
  return {orders,largest,period,overlap,clock:Math.round((stop-start)/dt)+1,
    conditional:!!ambient?.commands.some(c=>!("at" in c))};
}
