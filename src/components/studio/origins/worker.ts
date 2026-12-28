import { expand } from "@/domain/studio/origins/ledger";
import { solve, type Selection } from "@/domain/studio/origins/solve";
import { ledgerId, originId, proofFile } from "@/domain/studio/origins/evidence";
import { balanceId } from "@/domain/studio/boundary/record";
import type { SimulationResult } from "@/domain/dynamics/simulate";
import type { Account } from "@/domain/studio/boundary/catalog";
import type { Audit } from "@/domain/studio/boundary/audit";

type Request={type:"run";source:string;exercise?:string;account:Account;run:SimulationResult;b:Audit;from?:Selection;to?:Selection};
let exportProof:(()=>string)|undefined;
self.onmessage=async({data}:MessageEvent<Request|{type:"proof"}>)=>{
  try{
    if(data.type==="proof"){
      if(!exportProof)throw new Error("Run the origin calculation first.");
      self.postMessage({type:"proof",text:exportProof()});
      return;
    }
    const {source,exercise,account,run,b,from,to}=data;
    const g=expand(run,account,b);
    self.postMessage({type:"ready",inputs:g.inputs,outputs:g.outputs});
    const solution=solve(g,from,to);
    const {result}=solution;
    const balance=await balanceId(source,b,{},exercise);
    const ledger=await ledgerId(g);
    const id=await originId(balance,ledger,result.input,result.output,solution);
    exportProof=()=>proofFile(g,solution,id);
    self.postMessage({type:"result",source,balance,ledger,id,result});
  }catch(e){
    self.postMessage({type:"issue",stage:data.type,reason:e instanceof Error?e.message:"Could not trace origins."});
  }
};
