import {book,component,constant,input,measure,mount,output,read,wire} from "./helpers";
import type {Book,Definition,PortClause} from "../format";

const kw=(id:string,name:string,eq:string)=>read(id,name,eq,"kW");
function limit(name:string,terms:Record<string,number>,max=0):PortClause{
  return {name,terms,max};
}
function stage(id:string,name:string,capacity:number,efficiency:number,loss:number,power:number,heat:number){
  const d=component(id,name,"One power input splits into useful output and measured losses.",[
    constant("feed","Power in",0,"kW"),constant("ratio","Transfer ratio",efficiency),
    constant("fraction","Heat estimate",loss),
    kw("useful","Power out","feed * ratio"),kw("waste","Heat","feed * fraction")
  ],[],[input("feed","Power in"),output("useful","Power out"),output("waste","Heat")]);
  d.portContract={ranges:{feed:[0,capacity],useful:[0,power],waste:[0,heat]},
    provides:[limit("Transfer limit",{useful:1,feed:-efficiency}),limit("Heat limit",{waste:1,feed:-loss})]};
  return d;
}
export function powertrain():Book{
  const root:Definition=component("plant","Twin powertrain",
    "Two drive trains share a 120 kW bus. Test the joint power balance using only their public port contracts.",
    [constant("north_feed","North supply",80,"kW"),constant("south_feed","South supply",40,"kW"),
      mount("north","North drive","drive"),mount("south","South drive","drive"),
      kw("traction","Shaft power","north.shaft + south.shaft"),
      kw("rejected","Total heat","north.heat + south.heat"),
      kw("accounted","Accounted power","traction + rejected")],
    [wire("north_feed","north.supply"),wire("south_feed","south.supply")],
    [input("a","North supply","north_feed"),input("b","South supply","south_feed"),
      output("shaft","Shaft power","traction"),output("heat","Rejected heat","rejected")],
    [measure("Power budget","accounted","maximum",{max:120})]);
  root.portContract={ranges:{a:[0,100],b:[0,100],shaft:[0,96],heat:[0,30]},
    requires:[limit("Shared supply",{a:1,b:1},120)],
    provides:[limit("Power balance",{shaft:1,heat:1},120)]};

  const drive=component("drive","Drive train","The drive transfers power through a motor and gearbox. Its public limits omit the link between shaft power and heat.",
    [constant("requested","Power request",0,"kW"),mount("motor","Motor"),mount("gear","Gearbox"),
      kw("loss","Heat","motor.waste + gear.waste")],
    [wire("requested","motor.feed"),wire("motor.useful","gear.feed")],
    [input("supply","Power request","requested"),output("shaft","Shaft power","gear.useful"),output("heat","Heat","loss")]);
  drive.portContract={ranges:{supply:[0,100],shaft:[0,80],heat:[0,25]},
    provides:[limit("Shaft ceiling",{shaft:1,supply:-.8}),limit("Thermal ceiling",{heat:1,supply:-.25})]};
  return book(1,.1,"hour",root,drive,
    stage("motor","Motor",100,.8,.2,80,20),stage("gear","Gearbox",80,.95,.05,76,4));
}

/** An upper and lower operating envelope. Preserving the lower bound
 * requires promises from the drive, motor and gearbox definitions. */
export function conservation(){
  const b=powertrain(),plant=b.definitions[0],spec=plant.portContract!;
  plant.name="Bus power limits";
  plant.note="The bus supplies 80 to 120 kW. Account for both the minimum and the maximum through each drive, motor and gearbox.";
  spec.requires!.push(limit("Supply floor",{a:-1,b:-1},-80));
  spec.provides!.push(limit("Minimum accounted power",{shaft:-1,heat:-1},-80));
  plant.measures[0].min=80;
  return b;
}
