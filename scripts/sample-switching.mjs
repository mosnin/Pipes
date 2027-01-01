// Development stress comparison. Pipe to scripts/challenge-switching.py.
import {createJiti} from "jiti";
import {resolve} from "node:path";
const j=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {assemble}=j("@/domain/studio/assemble");
const {rotatingDispatch}=j("@/domain/studio/examples/handoff");
const {assess}=j("@/domain/studio/switching/assess");
const {encode,certificate,pin}=j("@/domain/studio/switching/record");
const {decimal}=j("@/domain/studio/invariance/fraction");
const {Meter,flow,center,enclose,product,eye,mid,determinant}=j("@/domain/studio/switching/interval");
const {growth}=j("@/domain/studio/switching/cycles");

let seed=17;
function draw(n){
  seed=(Math.imul(1664525,seed)+1013904223)>>>0;
  return Math.floor(n*seed/4294967296);
}
for(let i=0;i<1000;i++){
  const meter=new Meter(),n=1+draw(6),count=1+draw(5);
  let p=eye(n);
  const legs=[];
  for(let k=0;k<count;k++){
    const t=(1+draw(20))/16;
    const raw=Array.from({length:n},(_,j)=>Array.from({length:n},(_,l)=>j===l?-1:
      i%3===0&&((k%2===0)===(j<l))?0:(draw(41)-20)/8));
    const a=enclose(raw.map(r=>r.map(decimal)));
    const f=flow(a,decimal(t),meter);
    p=product(f,p);
    legs.push({t,raw,transition:center(f)});
  }
  const bound=growth(p,meter);
  console.log(encode({legs,transition:center(p),det:mid(determinant(p,meter)),bound}));
}
const cases=[
 [4,1,0],[4,0,0],[4,2.126799,0],[4,2.1268,0],[4,2.15,0],
 [1.5,0,0],[2.4,0,0],[3.5,1,1],[3.5,1,2],[12,4,0],
 ...Array.from({length:86},()=>[(1+draw(32))/4,draw(21)/8,draw(5)])
];
for(const [index,[gain,hold,graph]] of cases.entries()){
  const book=rotatingDispatch();
  const rows=book.switching.modes;
  if(graph===1)rows[1].next=[];
  if(graph===2||graph===3){
    rows.push({id:"third",name:"Third",settings:{phase:graph===2?.5:1.2},hold,next:["staff"]});
    rows[1].next=graph===2?["third"]:["staff","third"];
  }
  if(graph===4)rows[0].settings.phase=-.25;
  for(const [i,m] of rows.entries()){
    m.hold=graph?hold+i/8:hold;
    m.settings["east.gain"]=gain;
  }
  const a=assemble(book);
  const r=assess(a,{scope:index%2?"east":""});
  console.log(encode({file:certificate(await pin(a,r),r)}));
}
