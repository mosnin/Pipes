import {book,carry,component,constant,flow,input,measure,mount,outside,output,read,stock,wire} from "./helpers";

// Both cells use the same phase. One is less aggressive. A frozen
// phase in [0,1] gives (s+1)^2 + gain^2 * phase * (1-phase).
export function rotatingDispatch(){
  const task="task";
  const a=book(12,.05,"h",
    component("handoff","Dispatch handoff",
      "Two rotating desks share a clock. In one phase they staff for reported demand. In the other they work off the queue. Each desk uses the same two-stage design.",
      [mount("east","East","desk",{"backlog.start":1}),mount("west","West","desk",{gain:1.5}),
        constant("phase","Work phase",0)],
      [wire("phase","east.phase","East clock"),wire("phase","west.phase","West clock")],[],
      [measure("East deviation","east.backlog.offset","maximum",{max:2}),
        measure("West deviation","west.backlog.offset","maximum",{max:2})]),
    component("desk","Rotating desk",
      "A larger gain moves more capacity in response to demand and pushes the backlog down faster. All amounts are signed differences from the reference service.",
      [mount("backlog","Backlog","stage"),mount("pool","Agent pool","stage"),
        constant("phase","Work phase",0),constant("gain","Response gain",4),
        read("relief","Work off backlog","-gain * phase * pool.level",task),
        read("staff","Staff for demand","gain * (1-phase) * backlog.level",task)],
      [wire("pool.level","relief","Available capacity","-"),wire("relief","backlog.input","Process work"),
        wire("backlog.level","staff","Need"),wire("staff","pool.input","Bring in agents"),
        wire("phase","relief","Work period"),wire("phase","staff","Staffing period","-"),
        wire("gain","staff","Adjustment"),wire("gain","relief","Adjustment","-")],
      [input("phase","Work phase")]),
    component("stage","Response stage",
      "Signed displacement from the reference service. One hour time constant.",
      [constant("target","Input",0,task),constant("start","Initial offset",0,task),constant("tau","Response time",1,"h"),
        stock("offset","Offset","start",task),outside(),flow("adjust","Correction","(target - offset) / tau","task/h")],
      [...carry("outside","adjust","offset"),wire("offset","adjust","Return","-")],
      [input("input","Demand","target"),output("level","Level","offset")]));
  // Both alternatives add a nested reporting desk. Its private lag follows
  // the same demand response and never feeds the public level back.
  // Changing the desk's own response time, unlike measuring it, matters.
  const stage=a.definitions.find(d=>d.id==="stage")!;
  function option(id:string,name:string,tau:number){
    const base=stage.parts.map(p=>p.id==="tau"&&p.kind==="constant"?{...p,value:tau}:p);
    const monitored=component(id,name,"An independent report follows the public reading.",
      [...base,mount("report","Reporting delay","stage")],
      [...stage.links,wire("offset","report.input","Internal report")],stage.ports);
    return {id,cost:1,model:book(12,.05,"h",monitored,stage)};
  }
  a.family={
    variants:[option("metered","Metered response",1),option("slower","Two-hour response",2)],
    slots:["east.pool","west.pool"].map(path=>({path,options:["metered","slower"]}))
  };
  a.switching={modes:[
    {id:"staff",name:"Staff",settings:{phase:0},hold:1,next:["work"]},
    {id:"work",name:"Work",settings:{phase:1},hold:1,next:["staff"]}
  ]};
  return a;
}
