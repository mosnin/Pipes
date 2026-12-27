import type {Plan,Task} from "./plan";

/**
 * Show branching order separately from the evidence each reviewer reads.
 * Only remove a transitive edge from this projection after confirming the
 * dependency lies on the same chain. Tasks retains the full input list.
 */
export function measurementLayout(plan:Plan,width:number) {
  const root=plan.tasks[0];
  if(!root.measurement || root.needs.length)return;
  const end=plan.tasks.at(-1);
  const output=end?.kind==="merge"?end:undefined;
  if(output && (output.merge?.length!==plan.tasks.filter(t=>t.kind==="approval").length ||
      plan.tasks.some(t=>t.kind==="approval"&&!output.merge?.includes(t.id))))return;
  const children=new Map<string,Task[]>();
  const ancestors=new Map<string,string[]>();
  ancestors.set(root.id,[]);
  let depth=0;
  for(const task of plan.tasks.slice(1)){
    if(task===output)continue;
    if(!task.when || (!task.measurement && task.kind!=="approval"))return;
    const parent=task.when.task,head=ancestors.get(parent);
    if(!head)return;
    const chain=[...head,parent];
    if(task.needs.some(id=>!chain.includes(id)))return;
    depth=Math.max(depth,chain.length);
    ancestors.set(task.id,chain);
    const next=children.get(parent)??[];
    next.push(task);
    children.set(parent,next);
  }
  const columns=depth+1+Number(!!output);
  const outline=width<Math.max(575,columns*147);
  const inset=outline?14:18, step=outline?Math.max(6,Math.min(22,(width-174)/Math.max(depth,1))):0;
  const lane=outline?0:width<800?29:40;
  const card=outline?Math.floor(width-inset*2-depth*step):
    Math.max(112,Math.min(202,Math.floor((width-inset*2-lane*(columns-1))/columns)));
  const height=outline?65:64;
  let cursor=0;
  const gap=outline?10:12;
  const positions=new Map<string,{x:number;y:number}>();
  function place(task:Task,d:number) {
    const first=cursor;
    if(outline || !children.has(task.id))cursor++;
    for(const next of children.get(task.id)??[])place(next,d+1);
    const row=outline?first:(cursor+first-1)/2;
    const column=!outline && task.kind==="approval"?depth:d;
    positions.set(task.id,{x:inset+column*(outline?step:card+lane),y:inset+(height+gap)*row});
  }
  place(root,0);
  if(output) {
    positions.set(output.id,{x:outline?inset:inset+(columns-1)*(card+lane),
      y:inset+(height+gap)*(outline?cursor++:(cursor-1)/2)});
  }
  return {
    outline,positions,height,card,lane,
    w:outline?width:2*inset+card*columns+lane*(columns-1),h:2*inset+cursor*(height+gap)-gap,
    edge:(source:string,target:string)=>{
      const a=positions.get(source)!,b=positions.get(target)!;
      const ey=b.y+height/2;
      if(outline && target===output?.id)return "M"+a.x+" "+(a.y+height/2)+" H5 V"+ey+" H"+b.x;
      if(outline)return "M"+(a.x+step/2)+" "+(a.y+height)+" V"+ey+" H"+b.x;
      const x=a.x+card,y=a.y+height/2;
      if(b.x-x>lane+1)return "M"+x+" "+y+" H"+(x+lane/2)+" V"+ey+" H"+b.x;
      return "M"+x+" "+y+" C"+(x+.6*lane)+" "+y+" "+(b.x-.6*lane)+" "+ey+" "+b.x+" "+ey;
    }
  };
}
