import {runSignalJobs,type Question,type WorkSession} from "../../../../integrations/fabric1/signals.mjs";
import {evidenceFor,runReceipt,type Envelope,type StatusRow,type Slot} from "./pass";

type Reading=Extract<Question,{kind:"collect"}>;
type Stamp={reference:string;task:string;attempt:number;ticket:string;at:number;record:string;costMicros:number};
export type PassRunner={
  session:WorkSession;
  now:()=>number;
  costMicros:number;
  read?:(question:Reading,expires:number)=>Promise<{ticket:string;unit:string;value:number;atMs:number;record:string}>;
  save:(key:string,stamp:Stamp)=>Promise<void>;
};

function ensure(value:unknown):asserts value{
  if(!value)throw Error("stop_dispatch");
}

// One position per leased task. No model, project input, instruction or URL
// participates in deciding a value. Even a controller with no subscriptions
// must match the independent rule table.
function check(slot:Slot,q:Question,env:Envelope,at:number){
  const {pass}=env;
  ensure(q.path===slot.path&&q.unit===slot.unit&&q.hold===pass.hold&&q.timeUnit===pass.timeUnit&&
    q.expected===pass.expected&&q.ticket===[pass.project,slot.task,slot.attempt].join(".")&&at<pass.before);
  if(q.kind==="collect"){
    ensure(slot.kind==="collect"&&q.lo===slot.lo&&q.hi===slot.hi&&q.error===slot.error&&
      q.freshMs===slot.freshMs&&q.issuedAt<=at&&q.issuedAt>=pass.issuedAt);
    return;
  }
  ensure(slot.kind==="confirm"&&q.posts.length===slot.observes.length&&
    slot.observes.every((path,i)=>q.posts[i].path===path&&q.posts[i].validThrough>=at));
  const key=q.posts.map(p=>p.index).join("")||"*";
  ensure(q.key===key&&slot.rules.find(r=>r.key===key)?.exact===q.exact);
}

export async function executePass(file:Envelope,runner:PassRunner){
  const {reference,pass}=file;
  const {session,now,costMicros}=runner;
  const startedAt=now();
  ensure(startedAt>=pass.issuedAt&&startedAt<pass.before);
  ensure(Number.isSafeInteger(costMicros)&&costMicros>=0&&pass.tasks.every(t=>costMicros<=t.cap));
  const {project,role,version,review,expected,before}=pass;
  const rows:StatusRow[]=pass.tasks.map(s=>({task:s.task,attempt:s.attempt,cap:s.cap,state:"unstarted"}));
  let next=0,stop=false,calls=0;
  async function run(i:number){
    const row=rows[i],slot=pass.tasks[i];
    const {attempt,cap,task}=row;
    const evidence=evidenceFor(reference,i);
    const clipped:WorkSession={
      tools:()=>session.tools(),
      call:async(name,cmd)=>{
        ensure(now()<before&&name==="work_project"&&cmd.project===project&&cmd.taskId===task);
        if(cmd.op==="claim"){
          ensure(!stop&&cmd.role===role&&cmd.signal===true&&cmd.readOnly===true);
          calls++;
          return session.call(name,{...cmd,signalGuard:{expected,cap,pass:{attempt,version,review,before}}});
        }
        ensure(cmd.op==="report"&&cmd.attempt===attempt&&cmd.costMicros===costMicros&&cmd.success===true);
        calls++;
        return session.call(name,cmd);
      }
    };
    // Preserve idempotency even if delivery was ambiguous. The same file
    // always derives the same bounded keys. Only a report may be sent twice.
    const answer=await runSignalJobs(clipped,{project,role,expected,tasks:[task],budgetMicros:cap,
      batch:reference.slice(4,44),leaseSeconds:60},async(q,context)=>{
      ensure(context.attempt===attempt&&context.limitMicros===cap);
      check(slot,q,file,now());
      const expires=Math.min(before,context.expires);
      const stamp=async(record:string)=>{
        const at=now();
        ensure(at<expires);
        await runner.save(evidence,{reference,task,attempt,ticket:q.ticket,record,at,costMicros});
        ensure(now()<expires);
      };
      if(q.kind==="confirm"){
        await stamp("rule");
        return {key:q.key,exact:q.exact,evidence,costMicros};
      }
      const reading=await runner.read!(q,expires);
      const {atMs,value,record,unit}=reading;
      ensure(reading.ticket===q.ticket&&unit===slot.unit&&Number.isSafeInteger(atMs)&&atMs>=q.issuedAt&&atMs<=now()&&
        now()<=atMs+q.freshMs&&Number.isFinite(value)&&value>=q.lo-q.error&&value<=q.hi+q.error&&
        /^r2\.[A-Za-z0-9_-]{1,90}$/.test(record));
      await stamp(record);
      return {value,unit,atMs,evidence,costMicros};
    },{now});
    const result=answer.rows?.[0];
    if(result?.state==="recorded"&&result.attempt===attempt&&result.costMicros===costMicros){
      row.state="recorded";row.costMicros=costMicros;
    }else if(result?.state==="unavailable"&&result.attempt===undefined){
      row.state="unavailable";
    }else{row.state="check";stop=true;}
  }
  async function worker(){
    while(!stop&&next<rows.length&&now()<before){
      const i=next++;
      try{await run(i);}catch{rows[i].state="check";stop=true;}
    }
  }
  await Promise.all(Array.from({length:pass.concurrency},worker));
  const status=rows.every(row=>row.state==="recorded")?"complete":
    stop||rows.some(row=>row.state==="unstarted")?"stopped":"partial";
  return runReceipt.parse({
    format:"fabric1.signal-dispatch.v1",environment:pass.environment,reference,project,version,review,expected,role,status,calls,
    rows,startedAt,endedAt:now(),budgetMicros:pass.budgetMicros,
    committedMicros:rows.reduce((n,r)=>n+(r.costMicros??0),0),
    unresolvedMicros:rows.reduce((n,r)=>n+(r.state==="check"?r.cap:0),0),
    external_action_authorized:false
  });
}
