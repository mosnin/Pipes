// Exhaust all deterministic two-state systems over one caller input, one
// public response and one hidden step. Compare with challenge-interfaces.py.
import { createJiti } from "jiti";
import { resolve } from "node:path";
const j = createJiti(import.meta.url, {alias:{"@":resolve("src")}});
const { compare } = j("@/domain/studio/interfaces/compare");
const { extractProof,verifyProof } = j("@/domain/studio/interfaces/proof");
const ports = ["input","reply","private"].map((role,i)=>({role,id:String(i),name:role}));
const machines = Array.from({length:3**6},(_,n) => ({
  ports,
  nodes:[0,1].map(from=>({
    terminal:false,
    out:ports.flatMap((_,action)=>{
      const to = Math.floor(n / 3**(3*from+action))%3-1;
      return to<0?[]:[{from,to,action}];
    })
  }))
}));
for (const [i,left] of machines.entries()) {
  let line="";
  for (const [j,right] of machines.entries()) {
    let code=0;
    for(const [bit,mode] of ["service","peer"].entries()) {
      const result=compare(left,right,mode);
      const proof=extractProof(result);
      if (!proof || !verifyProof(left,right,mode,proof)) throw Error("Unverified comparison "+[i,j,mode]);
      if (result.status==="refines") code |= 1<<bit;
    }
    line+=code;
  }
  console.log(line);
}
