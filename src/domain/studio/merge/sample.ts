import {assemble,type Assembly} from "../assemble";
import {example} from "../examples";
import {fail,type Book} from "../format";
import {sameContent} from "../composition";

// The teams agree on sixteen review slots. Each plan consumes sixteen
// in isolation. Resolving both the default and the local exception
// against the shared pool needs seventeen.
export function reviewDrafts(a:Assembly,conflicting=false){
  if(!sameContent(a.book,assemble(example("research")).book))
    fail("Open the original Research program for this comparison.");
  const left=structuredClone(a.book),right=structuredClone(a.book);
  const review=(b:Book)=>b.definitions.find(d=>d.id==="review")!;
  const root=(b:Book)=>b.definitions.find(d=>d.id===b.root)!;
  left.pools![0].limit=16;
  right.pools![0].limit=conflicting?17:16;
  const capacity=review(left).parts.find(p=>p.id==="capacity");
  const data=root(right).parts.find(p=>p.id==="data");
  if(capacity?.kind!=="constant"||data?.kind!=="system")fail("Check the two review teams.");
  capacity.value=8;
  data.settings={...data.settings,capacity:9};
  review(left).protocol!.transitions.push({
    from:"accepted",to:"active",on:"reopen",name:"Reopen review"
  });
  root(right).protocol!.sync.push({
    id:"assign",name:"Assign both reviewers",members:["data.take","methods.take"]
  });
  return {left:assemble(left),right:assemble(right)};
}
