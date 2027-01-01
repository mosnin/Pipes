import { z } from "zod";
import { canonicalJson,sha256Hex } from "@/domain/runs/version";
import { parse } from "@/domain/cloud/plan";
import type { Assembly } from "../assemble";
import { fail } from "../format";
import type { Packet } from "../transitions/run";
import { prepareClock,clock,calendar,lengths,history } from "./clock";
import { evidence,replay,study,version } from "./simulation";
import { games } from "./game";
import { advise,handoffs } from "./advice";

const id=z.number().int().min(0).max(4095);
const request=z.strictObject({
  show:z.enum(["quote","summary","cells","calendar","world","certificate","trace","follow"]).default("summary"),
  clock:clock.optional(),expected:z.string().regex(/^(?:faq|fag)_[a-f0-9]{64}$/).optional(),
  game:z.enum(games).optional(),world:id.optional(),plan:id.optional(),history:handoffs.optional()
});

export async function timingAgent(
  a:Assembly,parent:Packet,value:unknown,offset:number,limit:number,defaults?:unknown
){
  const ask=parse(request,value);
  const {plan,world,show,expected}=ask;
  if((show==="follow")!==!!ask.history)fail("Use a timed history only for follow.");
  if((show==="certificate")!==!!ask.game)fail("Choose one timing game only for certificate.");
  if((show==="world"||show==="trace")!==(world!==undefined))fail("Supply a duration index for world or trace.");
  if((show==="calendar"||show==="trace")!==(plan!==undefined))fail("Supply a calendar index for calendar or trace.");
  const s=prepareClock(a,parent.report,ask.clock??defaults);
  const {budget:b}=s;
  const brief={source:parent.source,planRef:parent.digest,external_action_authorized:false};
  const ref="faq_"+await sha256Hex(canonicalJson({version,plan:parent.digest,clock:s.clock}));
  if(expected?.startsWith("faq_")&&ref!==expected)fail("The timing request changed. Check the duration and dispatch windows.");
  if(world!==undefined&&world>=b.worlds)fail("Choose a duration index listed by the timing quote.");
  if(plan!==undefined&&plan>=b.plans)fail("Choose a calendar index listed by the timing quote.");
  const page=<T>(n:number,item:(i:number)=>T,maximum=12)=>{
    const count=Math.min(Math.max(0,n-offset),limit,maximum);
    const values=Array.from({length:count},(_,k)=>item(offset+k));
    const end=offset+count;
    const result={items:values,total:n,...(end<n&&count>0?{next:end}:{})};
    if(JSON.stringify(result).length>16000)fail("Use a smaller page for long installed paths.");
    return result;
  };
  if(show==="quote"){
    if(expected?.startsWith("fag_"))fail("Use a request reference for a timing quote.");
    return {...brief,request:ref,...b};
  }
  const proof=await evidence(parent,study(a,s));
  if(expected?.startsWith("fag_")&&expected!==proof.digest)fail("The timing evidence changed. Review a fresh result.");
  const {report:r}=proof;
  const info={...brief,request:proof.request,digest:proof.digest};
  if(show==="cells"){
    return {...info,...page(r.rows.length,i=>({plan:Math.floor(i/b.worlds),world:i%b.worlds,...r.rows[i]}))};
  }
  if(show==="world"){
    const delay=lengths(s,world!);
    return {...info,world,...page(delay.length,i=>({job:i,path:s.changes[i].path,ticks:delay[i]}))};
  }
  if(show==="calendar")return {...info,plan,starts:calendar(s,plan!)};
  if(show==="certificate"){
    const game=r.games[ask.game!];
    const n=Math.max(game.plans?.length??0,game.counter?.length??0);
    return {...info,game:ask.game,state:game.state,...page(n,i=>({
      ...(game.plans?.[i]!==undefined?{world:i,choose:game.plans[i]}:{}),
      ...(game.counter?.[i]!==undefined?{plan:i,defeatedBy:game.counter[i]}:{})
    }))};
  }
  if(show==="trace"){
    const detail=replay(a,s,plan!,world!);
    if(canonicalJson(detail.cell)!==canonicalJson(r.rows[plan!*b.worlds+world!]))fail("The selected timeline did not reproduce.");
    const {trace,timeline,cell}=detail;
    return {...info,timeline,cell,...(trace&&page(trace.times.length,i=>({
      time:trace.times[i],value:trace.values[i],handoff:trace.final?.[i]
    }),48))};
  }
  if(show==="follow"){
    const {paths, ...position}=advise(parent,s,proof,ask.history);
    return {...info,...position,...page(paths.length,i=>paths[i])};
  }
  const compare=games.map(game=>{
    const {state,finish,possible,score,witness}=r.games[game];
    return {game,state,finish,possible,score,
      ...(witness===undefined?{}:{example:history(s,Math.floor(witness/b.worlds),witness%b.worlds)})};
  });
  return {...info,budget:b,unit:r.unit,endUnit:r.endUnit,...r.counts,compare};
}
