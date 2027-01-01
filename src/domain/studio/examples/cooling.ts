import { book, carry, component, constant, flow, input, measure, mount, outside, output, read, stock, wire } from "./helpers";

const energy="kwh", power=energy+"/hour", temp="k";

// The rack is a lumped thermal mass. Coolant is an ideal reservoir with a
// constant inlet temperature. The calibration fixture uses a separate analytic
// solution, with repeatable measurement errors, never this simulated trace.
export function cooling() {
  return book(2,.05,"hour",
    component("compute","Compute rack cooling",
      "Identify how quickly a liquid-cooled rack stores and releases heat. A power step starts each test at coolant temperature. All observations in this example are synthetic.",
      [constant("load","Rack load",20,power), constant("speed","Pump setting",1),
        constant("supply","Coolant inlet",293.15,temp),
        mount("rack","Compute rack"),mount("loop","Coolant loop"),
        read("outlet","Rack temperature","supply + rack.rise",temp)],
      [wire("load","rack.generated","Electrical load"),wire("speed","loop.speed","Flow control"),
        wire("rack.rise","loop.rise","Temperature rise"),wire("loop.removed","rack.rejected","Heat removed"),
        wire("rack.rise","outlet"),wire("supply","outlet")],
      [output("outlet","Rack temperature")],
      [measure("Maximum rack temperature","outlet","maximum",{max:322}),
        measure("Final heat rejection","loop.removed","end")]),
    component("rack","Compute rack","Accumulated energy determines the temperature rise above the coolant inlet.",
      [constant("generated","Heat input",20,power),constant("rejected","Heat output",0,power),
        mount("body","Thermal mass")],
      [wire("generated","body.input"),wire("rejected","body.output")],
      [input("generated","Heat input"),input("rejected","Heat output"),output("rise","Temperature rise","body.rise")]),
    component("body","Thermal mass","Energy above equilibrium divided by effective heat capacity.",
      [constant("capacity","Effective heat capacity",.6,energy+"/"+temp),
        constant("input","Heat input",0,power),constant("output","Heat output",0,power),
        outside("source","Chips"),flow("heating","Heating","input",power,true),
        stock("stored","Stored heat",0,energy,true),flow("cooling","Cooling","output",power,true),
        outside("sink","Cold plate"),read("rise","Temperature rise","stored / capacity",temp)],
      [...carry("source","heating","stored"),...carry("stored","cooling","sink"),
        wire("input","heating"),wire("output","cooling"),wire("stored","rise"),wire("capacity","rise",undefined,"-")],
      [input("input","Heat input"),input("output","Heat output"),output("rise","Temperature rise")]),
    component("loop","Coolant loop","Effective thermal conductance scales with the assumed pump setting.",
      [constant("speed","Pump setting",1),constant("rise","Temperature rise",0,temp),
        constant("transfer","Conductance",1.6,power+"/"+temp),
        read("removed","Heat removed","transfer * speed * rise",power)],
      [wire("speed","removed"),wire("rise","removed"),wire("transfer","removed")],
      [input("speed","Pump setting"),input("rise","Temperature rise"),output("removed","Heat removed")]));
}
