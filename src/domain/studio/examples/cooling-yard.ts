import {book,carry,component,constant,flow,input,measure,mount,output,outside,read,stock,wire} from "./helpers";

// Heat rejection is a scalar signal from an ideal controller. Material
// transfers remain inside the mass. An initially open socket rejects zero.
export function coolingYard(){
  const e="kwh",p=e+"/hour",k="k";
  return book(3,.05,"hour",
    component("yard","Cooling yard","Connect three rack sensors to three coolant controllers. Keep each temperature rise within 10 K. The model treats coolant as an ideal reservoir.",
      [mount("north","North rack","rack",{load:35}),
       mount("east","East rack","rack",{load:14}),
       mount("west","West rack","rack",{load:9}),
       mount("one","Loop 1","loop",{gain:1.5}),
       mount("two","Loop 2","loop",{gain:4.5}),
       mount("three","Loop 3","loop",{gain:2.5}),
       read("peak","Hottest rack","max(north.rise, max(east.rise, west.rise))",k)],
      [],[output("peak","Hottest rack")],
      [measure("Hottest rack","peak","maximum",{max:10})]),
    component("rack","Compute rack","A reusable rack exposes a temperature measurement and accepts a cooling command.",
      [mount("mass","Thermal mass"),constant("load","IT load",18,p)],
      [wire("load","mass.generated")],[input("cool","Cooling power","mass.removed"),output("rise","Temperature rise","mass.rise")],
      [measure("Temperature rise","mass.rise","maximum",{max:10})]),
    component("mass","Thermal mass","Stored energy divided by effective heat capacity gives the rise over coolant temperature.",
      [constant("capacity","Heat capacity",1,e+"/"+k),
        constant("generated","Heat generated",18,p),constant("removed","Heat removed",0,p),
        outside("source","Chips"),flow("heating","Heating","generated",p,true),
        stock("heat","Stored heat",0,e,true),flow("cooling","Cooling","removed",p,true),outside("sink","Coolant"),
        read("rise","Temperature rise","heat / capacity",k)],
      [...carry("source","heating","heat"),...carry("heat","cooling","sink")],
      [input("generated","Heating power"),input("removed","Cooling power"),output("rise","Temperature rise")]),
    component("loop","Coolant controller","Apply the controller conductance to one measured temperature rise.",
      [constant("gain","Conductance",2.5,p+"/"+k),constant("sensor","Sensor reading",0,k),
        read("power","Cooling power","gain * sensor",p)],
      [],[input("sensor","Sensor reading"),output("power","Cooling power")]));
}
