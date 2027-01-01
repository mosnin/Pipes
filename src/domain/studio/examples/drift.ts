import type {Book} from "../format";
import {book,component,constant,read,stock,flow,input,output,mount,outside,wire,carry} from "./helpers";

export function drift():Book{
  const speed="m/s",acc="m/s^2";
  const root=component("platform","Rotating frames",
    "Two instruments estimate velocity in frames rotating at different rates. Both damp a velocity error. Test an acceleration disturbance along the x axis of each instrument.",
    [mount("left","Left instrument","frame"),mount("right","Right instrument","frame",{spin:.75})],[]);
  const frame=component("frame","Rotating instrument",
    "The measured error turns between axes and decays in the absence of acceleration error. Rotation alone preserves its magnitude.",
    [constant("spin","Rotation rate",.5,"1/s"),mount("x","X velocity","axis"),mount("y","Y velocity","axis"),
      read("across","X contribution","-spin * y.total",acc),read("along","Y contribution","spin * x.total",acc)],
    [wire("y.total","across","Cross coupling","-"),wire("x.total","along"),wire("spin","across"),wire("spin","along"),
      wire("across","x.rate"),wire("along","y.rate")]);
  const axis=component("axis","Velocity channel","The velocity estimate returns to zero over a one second time constant.",
    [constant("added","Acceleration",0,acc),constant("decay","Correction",1,"1/s"),
      stock("error","Velocity error",0,speed),outside(),flow("drift","Error rate","added - decay * error",acc)],
    [...carry("outside","drift","error"),wire("added","drift"),wire("error","drift","Correction","-"),wire("decay","drift")],
    [input("rate","Acceleration","added"),output("total","Velocity error","error")]);
  const model=book(32,.025,"s",root,frame,axis);
  model.propagation={loads:[
    {state:"left.x.error",rate:1,limit:.82},{state:"left.y.error",rate:0,limit:.45},
    {state:"right.x.error",rate:1,limit:.78},{state:"right.y.error",rate:0,limit:.55}
  ],options:[{path:"left.x.decay",to:2},{path:"right.x.decay",to:2}]};
  return model;
}
