/** A turn is either chosen by the dispatcher (some response must work)
 * or by an outside actor (every response must work). The dispatcher sees
 * past choices only. Unknown leaves are never admitted. We solve a second
 * game granting every unknown a pass to bound what more tests could buy.
 * Ordinals are local to the fixed prefix. Turn labels are one-based. */
export type Verdict="pass"|"fail"|"unknown";
export type Game={width:number;slots:number;fixed:number[];outcomes:Verdict[]};
export type Owner="outside"|"dispatcher";
export type Position={
  turn:number;past:number[];status:Verdict;kept:number;possible:number;
  owner?:Owner;children:Position[];index?:number;
};
export type Option={turns:number[];status:Verdict;kept:number;possible:number};
export type Authority={
  options:Option[];frontier:Option[];ceiling:Option[];recommended:Option;
  available:number[];minimum?:number;optimistic?:number;
};
const range=(n:number)=>Array.from({length:n},(_,i)=>i);

function check(g:Game) {
  const {width,slots,fixed,outcomes}=g;
  if(!Number.isInteger(width)||width<2||width>4||!Number.isInteger(slots)||slots>12||slots<1||
    fixed.length>slots||fixed.some(k=>!Number.isInteger(k)||k<0||k>=width)||
    outcomes.length!==width**(slots-fixed.length)||outcomes.length>64||
    outcomes.some(k=>!(["pass","fail","unknown"] as const).includes(k)))
    throw new Error("Give one outcome for every order in a bounded schedule family.");
}
export function openTurns(g:Game) {
  check(g);
  return range(g.slots-g.fixed.length).map(k=>k+g.fixed.length+1);
}
function validate(choices:number[],eligible:number[]) {
  if(choices.some(k=>!eligible.includes(k))||new Set(choices).size!==choices.length)
    throw new Error("Choose distinct, available turns after the fixed start.");
  return [...choices].sort((a,b)=>a-b);
}

export function decide(g:Game,turns:number[]):Position {
  const owned=new Set(validate(turns,openTurns(g)));
  const lanes=range(g.width);
  function visit(past:number[],index:number,stride:number):Position {
    const turn=past.length+1;
    if(turn>g.slots) {
      const status=g.outcomes[index];
      return {turn,past,index,status,kept:Number(status==="pass"),possible:Number(status!=="fail"),children:[]};
    }
    const control=owned.has(turn);
    const children=lanes.map(k=>visit([...past,k],index+stride*k,stride*g.width));
    const retained=(key:"kept"|"possible")=>!control && children.some(c=>!c[key])?0:children.reduce((s,c)=>s+c[key],0);
    const kept=retained("kept"),possible=retained("possible");
    return {turn,past,children,kept,possible,owner:control?"dispatcher":"outside",status:kept?"pass":possible?"unknown":"fail"};
  }
  return visit([...g.fixed],0,1);
}
function frontier(opts:Option[],key:"kept"|"possible") {
  let best=0;
  const result:Option[]=[];
  for(const t of opts.filter(t=>t[key]>0).sort((a,b)=>a.turns.length-b.turns.length||b[key]-a[key])) {
    if(t[key]>best || t[key]===best && result.at(-1)?.turns.length===t.turns.length) {
      best=t[key];
      result.push(t);
    }
  }
  return result;
}

/** At most 2^6 permission sets. Keep all ties, including alternatives
 * with different assignments of authority and the same coverage. */
export function authority(g:Game,available=openTurns(g)):Authority {
  const all=validate(available,openTurns(g));
  const options=range(2**all.length).map(mask=>{
    const turns=all.filter((_,i)=>(mask&(1<<i))!==0);
    const {status,kept,possible}=decide(g,turns);
    return {turns,status,kept,possible};
  });
  const reliable=frontier(options,"kept"),ceiling=frontier(options,"possible");
  const recommended=reliable[0]??ceiling[0]??options[0];
  return {options,available:all,frontier:reliable,ceiling,recommended,
    minimum:reliable[0]?.turns.length,optimistic:ceiling[0]?.turns.length};
}

export function follow(root:Position,path:number[]) {
  let pos=root;
  for(const k of path) {
    if(!Number.isInteger(k)||!pos.children[k]) throw new Error("Use a valid sequence after the fixed start.");
    pos=pos.children[k];
  }
  return pos;
}

/** A failed outside turn needs just one hostile choice. At a controlled
 * turn the counterstrategy must cover every proposal. A single failing
 * path alone cannot refute a contingent strategy. */
export function blockers(root:Position):number[] {
  if(root.kept) return [];
  if(root.index!==undefined) return [root.index];
  if(root.owner==="dispatcher")return root.children.flatMap(blockers);
  return blockers(root.children.find(c=>c.status===root.status)!);
}

export function retained(root:Position):number[] {
  if(!root.kept)return [];
  if(root.index!==undefined)return [root.index];
  return root.children.flatMap(retained);
}

export function boundary(root:Position,index:number) {
  const b=root.children.length;
  if(!Number.isInteger(index)||index<0||index>=count(root))throw new Error("Choose an order in this test.");
  function count(p:Position):number {
    return p.index!==undefined?1:p.children.length*count(p.children[0]);
  }
  let here=root,k=index;
  while(here.kept && here.children.length) {
    here=here.children[k%b];
    k=Math.floor(k/b);
  }
  return here;
}
