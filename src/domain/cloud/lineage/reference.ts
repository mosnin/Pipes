import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import type {scope,Trace} from "./trace";

// Numbering and routes are bound to the complete authorized window and
// direction. A what-if changes the answer without renumbering records.
export async function reference(t:Trace, workspace:string, window:ReturnType<typeof scope>){
  const {nodes,links,root,direction}=t.frame;
  const ordered={
    kind:"fabric1.work-trace.v1", workspace, window, root, direction,
    nodes:nodes.map(n=>[n.key,n.kind,n.state??null]),
    links:links.map(row=>Array.from(row).sort(([a],[b])=>a-b))
  };
  return "fwt_"+await sha256Hex(canonicalJson(ordered));
}
