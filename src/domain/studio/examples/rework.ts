import {book,component,constant,read,stock,flow,input,output,mount,outside,measure,wire,carry} from "./helpers";
import type {Book} from "../format";

export function rework():Book{
  const task="task";
  const root=component("network","Rework network",
    "Two review teams use a common relay. A review can return to the same team or raise work through the shared relay.",
    [mount("east","East team","desk",{"intake.bias":2}),
      mount("west","West team","desk",{receive:.4,"intake.bias":1}),
      mount("relay","Shared relay","stage",{bias:.5}),
      constant("share","Relay share",1),
      read("broadcast","Shared review pressure","share * (east.signal + west.signal) / 2",task)],
    [wire("east.signal","broadcast"),wire("west.signal","broadcast"),wire("share","broadcast"),
      wire("broadcast","relay.feed"),wire("relay.total","east.external"),wire("relay.total","west.external")],
    [],[measure("East intake","east.intake.work","maximum",{max:8}),
      measure("East review","east.review.work","maximum",{max:6}),
      measure("West intake","west.intake.work","maximum",{max:6}),
      measure("West review","west.review.work","maximum",{max:4}),
      measure("Shared relay","relay.work","maximum",{max:5})]);
  const desk=component("desk","Review team","The same review rule runs at both sites. The west site takes fewer shared requests.",
    [mount("intake","Intake","stage"),mount("review","Review","stage"),constant("external","Relay pressure",0,task),
      constant("receive","Relay response",.8),constant("repeat","Repeat fraction",.4),constant("send","Review fraction",.75),
      read("returned","Work returning","receive * external + repeat * review.total",task),
      read("forward","Needs review","send * intake.total",task)],
    [wire("external","returned"),wire("receive","returned"),wire("repeat","returned"),
      wire("review.total","returned"),wire("returned","intake.feed"),
      wire("intake.total","forward"),wire("send","forward"),wire("forward","review.feed")],
    [input("external","Relay pressure"),output("signal","Reviewed work","review.total")]);
  const stage=component("stage","Work stage","Signed departure from routine work. Each stage relaxes in one hour.",
    [constant("feed","Return demand",0,task),constant("tau","Adjustment time",1,"h"),constant("bias","Added rate",0,"task/h"),
      stock("work","Work offset",0,task),outside(),flow("adjust","Work rate","(feed - work) / tau + bias","task/h")],
    [wire("feed","adjust"),wire("work","adjust","Return","-"),...carry("outside","adjust","work")],
    [input("feed","Demand"),output("total","Offset","work")]);
  const b=book(48,.1,"h",root,desk,stage);
  b.propagation={
    loads:[
      {state:"east.intake.work",rate:2,limit:8},{state:"east.review.work",rate:0,limit:6},
      {state:"west.intake.work",rate:1,limit:6},{state:"west.review.work",rate:0,limit:4},
      {state:"relay.work",rate:.5,limit:5}
    ],
    options:["share","east.receive","west.receive","east.repeat","west.repeat"].map(path=>({path,to:0}))
  };
  return b;
}
