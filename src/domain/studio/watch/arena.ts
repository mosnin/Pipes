import { type Bounds, type Plant, type View, type Reading, Work, Limit, limits, validateView } from "./plant";

export type Reason="forbidden"|"terminal"|"stalled"|"conflict";
export type Branch={reading:number;to:number};
export type Choice={command:number|null;branches:Branch[]};
export type Memory={
  possible:number[];pending:number[];choices:Choice[];reason?:Reason;
  via?:{from:number;choice:number;branch:number};
};
export type Arena={
  view:View;nodes:Memory[];readings:Reading[];
  size:{choices:number;branches:number;memberships:number;work:number};
};
const ascending=(a:number,b:number)=>a-b;
const sort=(s:Set<number>)=>[...s].sort(ascending);

/** Every transition is clocked. The dispatcher knows its own acknowledged
 * command. A competing outside event preempts a command and generates
 * either its selected ID or the undifferentiated #tick observation.
 * This model does not assume that a hidden transition occurs instantaneously.
 *
 * A command must work in every possible active state. Waiting with no
 * command is safe only when every state can advance without one. */
export function build(p:Plant,selection:View,bounds:Bounds=limits):Arena {
  const work=new Work(bounds.work,"observation work");
  const view=validateView(p,selection);
  const events=new Set(view.events);
  const columns=view.fields.map(f=>p.fields.indexOf(f));
  const readings:Reading[]=[],nodes:Memory[]=[];
  const images=new Map<string,number>(), ids=new Map<string,number>();
  const size={choices:0,branches:0,memberships:0,work:0};
  function read(event:string,next:number){
    work.count(1+columns.length);
    const values=columns.map(j=>p.values[next][j]);
    const key=JSON.stringify([event,values]);
    let id=images.get(key);
    if(id===undefined){
      id=readings.length;
      images.set(key,id);
      readings.push({event,values});
    }
    return id;
  }
  function intern(possible:number[],pending:number[],via?:Memory["via"]){
    const n=possible.length+pending.length;
    work.count(n);
    const key=possible.join(",")+"/"+pending.join(",");
    const known=ids.get(key);
    if(known!==undefined)return known;
    if(nodes.length>=bounds.states)throw new Limit("memory positions");
    if((size.memberships+=n)>bounds.memberships)throw new Limit("state memberships");
    const id=nodes.length;
    ids.set(key,id);
    nodes.push({possible,pending,choices:[],via});
    return id;
  }
  intern([0],p.positions[0].goal?[]:[0]);
  for(const [from,n] of nodes.entries()){
    // Terminal states end an execution. Include an absorbing observation
    // so the same recurrence condition also checks every terminal path.
    const active=n.possible.filter(i=>!p.positions[i].terminal);
    if(n.possible.some(i=>p.positions[i].unsafe)){n.reason="forbidden"; continue;}
    if(n.possible.some(i=>p.positions[i].terminal&&!p.positions[i].goal)){n.reason="terminal"; continue;}
    if(active.some(i=>p.positions[i].out.length===0)){n.reason="stalled";continue;}
    const support=new Map<number,number>();
    let wait=true;
    for(const i of active){
      const out=p.positions[i].out;
      work.count(out.length+1);
      let external=false;
      const seen=new Set<number>();
      for(const {action:a} of out){
        if(p.actions[a].external)external=true;
        else if(!seen.has(a)){
          seen.add(a);
          support.set(a,(support.get(a)??0)+1);
        }
      }
      if(!external)wait=false;
    }
    const allowed:(number|null)[]=[...support.keys()].filter(a=>support.get(a)===active.length).sort(ascending);
    if(wait)allowed.push(null);
    if(!allowed.length){n.reason="conflict";continue;}
    // After a cleared checkpoint start a fresh obligation for every
    // surviving execution. Only paths still waiting owe this round.
    const owing=new Set(n.pending.length?n.pending:n.possible);
    for(const command of allowed){
      if(++size.choices>bounds.choices)throw new Limit("command choices");
      const posts=new Map<number,{possible:Set<number>;pending:Set<number>}>();
      function advance(i:number,event:string,to:number){
        const j=read(event,to);
        let post=posts.get(j);
        if(!post){
          post={possible:new Set(),pending:new Set()};
          posts.set(j,post);
        }
        post.possible.add(to);
        if(owing.has(i)&&!p.positions[to].goal)post.pending.add(to);
      }
      for(const i of n.possible){
        const s=p.positions[i];
        work.count(s.out.length+1);
        if(s.terminal){advance(i,"#done",i);continue;}
        for(const {action,to} of s.out){
          const a=p.actions[action];
          if(a.external)advance(i,events.has(a.id)?a.id:"#tick",to);
          else if(action===command)advance(i,a.id,to);
        }
      }
      const branches:Branch[]=[];
      for(const [reading,post] of posts){
        if(++size.branches>bounds.arcs)throw new Limit("outcome branches");
        const to=intern(sort(post.possible),sort(post.pending),
          {from,choice:n.choices.length,branch:branches.length});
        branches.push({reading,to});
      }
      n.choices.push({command,branches});
    }
  }
  size.work=work.units;
  return {view,nodes,readings,size};
}
