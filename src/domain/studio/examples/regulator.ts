import {book,carry,component,constant,flow,input,measure,mount,outside,output,read,stock,wire} from "./helpers";

// All quantities are signed deviations in tasks from an operating point.
// A shared negative feedback path drives two instances of the same region.
// The synchronized cubic is (s+1)^3 + gain. A frozen neighbor halves the gain.
export function fleetRegulator(){
  const task="task";
  return book(24,.05,"h",
    component("regulator","Fleet dispatcher",
      "The dispatcher assigns spare agents from the average backlog of two regions. Each has a reporting lag and a ramp-up time.",
      [mount("east","East","region",{"queue.start":1}),mount("west","West","region"),
        constant("gain","Dispatch gain",10),
        read("request","Shared correction","gain * (east.report + west.report) / 2",task)],
      [wire("east.report","request","East signal"),wire("west.report","request","West signal"),
        wire("request","east.request","Assign east","+","control"),wire("request","west.request","Assign west","+","control")],
      [],[measure("East backlog deviation","east.queue.offset","maximum",{max:1.5}),
        measure("West backlog deviation","west.queue.offset","maximum",{max:1.5})]),
    component("region","Regional fleet",
      "A positive assignment decreases the backlog. The regional report follows that change with a lag.",
      [mount("queue","Backlog","stage"),mount("monitor","Reporting","stage"),mount("pool","Agent pool","stage"),
        read("relief","Queue relief","-pool.level",task)],
      [wire("queue.level","monitor.input","Observe"),wire("pool.level","relief","Reduce queue","-"),wire("relief","queue.input","Apply")],
      [input("request","Assignment","pool.input"),output("report","Report","monitor.level")]),
    component("stage","Response stage",
      "One step of the response. Output tracks input at its own pace. Values are signed deviations from normal load.",
      [constant("target","Incoming deviation",0,task),constant("start","Initial offset",0,task),constant("tau","Response time",1,"h"),
        stock("offset","Offset","start",task),
        outside(),flow("adjust","Adjustment","(target - offset) / tau","task/h")],
      [...carry("outside","adjust","offset"),wire("offset","adjust","Return","-")],
      [input("input","Demand","target"),output("level","Level","offset")]));
}
