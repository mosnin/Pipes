import { fail } from "../format";

// A policy picks a dispatch tick. Nature picks a duration vector.
// The move order is the information contract. Nature never sees a future
// action when refuting a policy in the responsive game.
export const games=["fixed","responsive","hindsight"] as const;
export type Game=typeof games[number];
export type Shape={starts:number[];times:number[]};
export type Evidence={
  state:"pass"|"fail"|"open"; finish:number; score?:number;
};
type Node={kind:"case";row:number}|{kind:"any"|"all";children:Node[]};
type Decision={
  game:Game;state:"pass"|"fail"|"open";finish?:number;possible?:number;
  score?:number;plans?:number[];counter?:number[];witness?:number;
};
export type Analysis=Record<Game,Decision>;
export const size=(xs:number[])=>xs.reduce((m,n)=>m*n,1);
export const maximum=4096;

function validate(shape:Shape,leaves:Evidence[]){
  const {starts,times}=shape;
  if(!starts.length||starts.length>64||starts.length!==times.length||
    [...starts,...times].some(n=>!Number.isSafeInteger(n)||n<1))
    fail("Each round needs a dispatch choice and a completion outcome.");
  const cells=size(starts)*size(times);
  if(cells>maximum||cells!==leaves.length)fail("Check one result per calendar and duration combination.");
  if(leaves.some(t=>!Number.isSafeInteger(t.finish)||t.finish<1||t.state==="pass"&&!Number.isFinite(t.score)))
    fail("Check the finish tick and score in the timing evidence.");
}

// Both player coordinates use mixed radix, in round order. The row index
// is calendar * world count + world. Swapping the quantifiers changes
// which coordinates an actor may observe, never which leaves are tested.
function tree(game:Game,shape:Shape):Node{
  const {starts,times}=shape,plans=size(starts),worlds=size(times);
  function step(kind:"any"|"all",n:number,get:(i:number)=>Node):Node{
    if(n===1)return get(0);
    return {kind,children:Array.from({length:n},(_,i)=>get(i))};
  }
  const end=(p:number,w:number):Node=>({kind:"case",row:p*worlds+w});
  if(game==="fixed")return step("any",plans,p=>step("all",worlds,w=>end(p,w)));
  if(game==="hindsight")return step("all",worlds,w=>step("any",plans,p=>end(p,w)));
  function more(i:number,p:number,w:number):Node{
    if(i===starts.length)return end(p,w);
    return step("any",starts[i],x=>step("all",times[i],y=>
      more(i+1,p*starts[i]+x,w*times[i]+y)));
  }
  return more(0,0,0);
}

export function digits(value:number,radices:number[]){
  if(!Number.isSafeInteger(value)||value<0||value>=size(radices))fail("Choose an index inside this timing study.");
  const out=Array<number>(radices.length);
  for(let i=out.length-1;i>=0;i--){
    out[i]=value%radices[i];value=Math.floor(value/radices[i]);
  }
  return out;
}

// Check a certificate separately from the search. A controller maps every
// world to a passing calendar. Its adversary maps every calendar to a
// failing world. Matching observations must give matching moves, including
// the empty history. Hindsight is not an executable policy.
export function verify(
  shape:Shape,leaves:Evidence[],game:Game,kind:"plans"|"counter",selected:number[],allowOpen=false
){
  validate(shape,leaves);
  const actor=kind==="plans";
  const plans=size(shape.starts),worlds=size(shape.times);
  const n=actor?worlds:plans,m=actor?plans:worlds;
  if(selected.length!==n)fail("The timing certificate omits a branch.");
  const memo=new Map<string,number>();
  for(let i=0;i<n;i++){
    const j=selected[i];
    if(!Number.isSafeInteger(j)||j<0||j>=m)fail("The certificate uses an unknown calendar or world.");
    const p=actor?j:i,w=actor?i:j,leaf=leaves[p*worlds+w];
    if(leaf.state!==(actor?"pass":"fail")&&!(allowOpen&&leaf.state==="open"))
      fail("A branch contradicts the timing certificate.");
    if(game!=="responsive"){
      if((actor?game==="fixed":game==="hindsight")&&selected[0]!==j)
        fail("A fixed choice cannot depend on a later observation.");
      continue;
    }
    const given=digits(i,actor?shape.times:shape.starts),move=digits(j,actor?shape.starts:shape.times);
    let prefix="";
    for(let r=0;r<move.length;r++){
      if(!actor)prefix+="/"+given[r];
      if(memo.has(prefix)&&memo.get(prefix)!==move[r])fail("The decision depends on future information.");
      memo.set(prefix,move[r]);
      if(actor)prefix+="/"+given[r];
    }
  }
  return true;
}

function finish(node:Node,leaves:Evidence[],allowOpen:boolean):number{
  if(node.kind==="case"){
    const item=leaves[node.row];
    return item.state==="pass"||allowOpen&&item.state==="open"?item.finish:Infinity;
  }
  const times=node.children.map(c=>finish(c,leaves,allowOpen));
  return (node.kind==="any"?Math.min:Math.max)(...times);
}

type Choice={score:number;rows:number[];witness:number};
function decision(node:Node,leaves:Evidence[],clock:number,kind:"plans"|"counter",open:boolean,sign:number):Choice|undefined{
  const actor=kind==="plans";
  if(node.kind==="case"){
    const {state,score,finish}=leaves[node.row];
    if(finish>clock||state!==(actor?"pass":"fail")&&!(open&&state==="open"))return;
    return {score:actor&&score!==undefined?sign*score:0,rows:[node.row],witness:node.row};
  }
  const options=node.children.map(c=>decision(c,leaves,clock,kind,open,sign));
  if(actor===(node.kind==="any")){
    let best:Choice|undefined;
    for(const c of options)if(c&&(!best||c.score>best.score))best=c;
    return best;
  }
  const rows:number[]=[];
  let worst:Choice|undefined;
  for(const c of options){
    if(!c)return;
    if(!worst||c.score<worst.score)worst=c;
    rows.push(...c.rows);
  }
  if(!worst)return;
  return {score:worst.score,rows,witness:worst.witness};
}

export function solveGame(shape:Shape,leaves:Evidence[],game:Game,direction:"minimum"|"maximum"):Decision{
  validate(shape,leaves);
  const root=tree(game,shape);
  const known=finish(root,leaves,false),optimistic=finish(root,leaves,true);
  const sign=direction==="minimum"?1:-1;
  const worlds=size(shape.times);
  const result:Decision={game,state:isFinite(known)?"pass":isFinite(optimistic)?"open":"fail"};
  // Optimize in two passes. A branch that finishes locally later may
  // improve the common worst reading at the same global deadline.
  function extract(kind:"plans"|"counter",deadline:number){
    const open=result.state==="open";
    const witness=decision(root,leaves,deadline,kind,open,sign);
    if(!witness)fail("The timing search could not reconstruct its evidence.");
    const selected=Array<number>(kind==="plans"?worlds:size(shape.starts)).fill(-1);
    for(const id of witness.rows){
      const i=Math.floor(id/worlds),j=id%worlds;
      selected[kind==="plans"?j:i]=kind==="plans"?i:j;
    }
    verify(shape,leaves,game,kind,selected,open);
    result[kind]=selected;
    result.witness=witness.witness;
    if(kind==="plans"&&!open)result.score=sign*witness.score;
  }
  if(isFinite(optimistic))result.possible=optimistic;
  if(isFinite(known))result.finish=known;
  if(result.state!=="fail")extract("plans",isFinite(known)?known:optimistic);
  if(result.state!=="pass")extract("counter",Infinity);
  return result;
}

export function analyze(shape:Shape,rows:Evidence[],direction:"minimum"|"maximum"):Analysis{
  const all=games.map(g=>solveGame(shape,rows,g,direction));
  for(let k=1;k<all.length;k++){
    for(const key of ["finish","possible"] as const)
      if((all[k][key]??Infinity)>(all[k-1][key]??Infinity))
        fail("The timing choices contradict their observation order.");
  }
  return {fixed:all[0],responsive:all[1],hindsight:all[2]};
}
