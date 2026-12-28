import {describe,it,expect} from "vitest";
import {outageSpectrum} from "@/domain/cloud/providers/loss";
function brute(paths:string[][]){
  const tools=[...new Set(paths.flat())].sort();
  let cut:null|string[]=null;
  const counts=Array.from({length:tools.length+1},()=>new Map<number,number>());
  for(let k=0;k<2**tools.length;k++){
    const lost=tools.filter((_,i)=>k&(1<<i));
    const ok=paths.filter(p=>p.every(t=>!lost.includes(t))).length;
    const col=counts[lost.length];
    col.set(ok,(col.get(ok)??0)+1);
    if(!ok&&(cut===null||lost.length<cut.length||(lost.length===cut.length&&lost.join()<cut.join())))cut=lost;
  }
  return {counts:counts.map(col=>[...col].sort(([a],[b])=>a-b).map(([survive,c])=>({survive,count:String(c)}))),cut};
}
describe("Loss of shared connections",()=>{
  it("counts repeated copies once per slug while preserving repeated branches",()=>{
    const p=outageSpectrum([["b","c"],["a","a","b"],["c","a"],["c","a"]]);
    expect(p).toMatchObject({status:"exact",cut:["a","b"],domain:"8"});
    expect(p.rows[1]).toMatchObject({lost:1,cases:"3",min:1,max:2,partial:"3",counts:[{survive:1,count:"2"},{survive:2,count:"1"}]});
    expect(p.rows[2]).toMatchObject({lost:2,cases:"3",none:"3"});
  });
  it("agrees with exhaustive enumeration for 2048 deterministic path families",()=>{
    let s=73901;
    const draw=(n:number)=>{s=(1664525*s+1013904223)>>>0;return Math.floor((s/4294967296)*n);};
    for(let i=0;i<2048;i++){
      const tools=Array.from({length:draw(10)+1},(_,k)=>"p"+k);
      const threshold=draw(9)+1;
      const paths=Array.from({length:draw(15)+1},()=>tools.filter(()=>draw(10)<threshold));
      const ref=brute(paths);
      const got=outageSpectrum(paths);
      expect(got.rows.map(r=>r.counts)).toEqual(ref.counts);
      expect(got.cut).toEqual(ref.cut);
    }
  },20_000);
  it("treats local work as immune, handles zero routes and never reports a partial minimum",()=>{
    expect(outageSpectrum([[],["x"],["y"]])).toMatchObject({cut:null,status:"exact",rows:[
      {min:3,max:3,all:"1"},{min:2,max:2,partial:"2"},{min:1,max:1,none:"0"}
    ]});
    expect(outageSpectrum([])).toMatchObject({status:"blocked",cut:[],rows:[]});
    for(const key of ["states","work","terms"])expect(outageSpectrum([["x"],["y"]],{[key]:0}))
      .toMatchObject({status:"limited",cut:null,rows:[]});
  });
  it("handles 128 unique tools on one path and 32 disjoint correlated groups with BigInt",()=>{
    const tools=Array.from({length:128},(_,k)=>"t"+k);
    const serial=outageSpectrum([tools]);
    expect(serial.cut).toEqual(["t0"]);
    expect(serial.rows[64].none).toBe("23951146041928082866135587776380551750");
    const independent=outageSpectrum(Array.from({length:32},(_,k)=>tools.slice(k*4,k*4+4)));
    expect(independent.status).toBe("exact");
    expect(independent.cut?.length).toBe(32);
    expect(independent.rows[32].none).toBe(String(4n**32n));
    expect(independent.rows[31].none).toBe("0");
    expect(independent.rows.reduce((n,r)=>n+BigInt(r.cases),0n)).toBe(1n<<128n);
  });
});
