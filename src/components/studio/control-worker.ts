import {ready} from "./calculation";
import {receive as trace} from "./wiring/trace";
import {receive as scale} from "./scale/worker";
import {receive as modes} from "./modes/worker";
import {receive as wiring} from "./wiring/worker";
import {receive as histories} from "./reach/worker";
import {receive as propagation} from "./propagation/worker";
import {receive as contracts} from "./contracts/worker";
import {receive as merge} from "./merge/worker";
import {receive as diagnose} from "./diagnosis/worker";
import {receive as response} from "./equivalence/worker";
import {receive as limits} from "./invariance/worker";
import {receive as signals} from "./signals/worker";
import {receive as joint} from "./joint-controls/worker";
import {receive as policy} from "./adaptive/worker";
import {receive as switching} from "./switching/worker";
import {receive as stability} from "./stability/worker";

export type Task =
  | ({view:"trace"} & Parameters<typeof trace>[0]["data"])
  | ({view:"scale"} & Parameters<typeof scale>[0]["data"])
  | ({view:"modes"} & Parameters<typeof modes>[0]["data"])
  | ({view:"wiring"} & Parameters<typeof wiring>[0]["data"])
  | ({view:"histories"} & Parameters<typeof histories>[0]["data"])
  | ({view:"propagation"} & Parameters<typeof propagation>[0]["data"])
  | ({view:"contracts"} & Parameters<typeof contracts>[0]["data"])
  | ({view:"merge"} & Parameters<typeof merge>[0]["data"])
  | ({view:"diagnose"} & Parameters<typeof diagnose>[0]["data"])
  | ({view:"match"} & Parameters<typeof response>[0]["data"])
  | ({view:"limits"} & Parameters<typeof limits>[0]["data"])
  | ({view:"signals"} & Parameters<typeof signals>[0]["data"])
  | ({view:"joint"} & Parameters<typeof joint>[0]["data"])
  | ({view:"policy"} & Parameters<typeof policy>[0]["data"])
  | ({view:"switching"} & Parameters<typeof switching>[0]["data"])
  | ({view:"stability"} & Parameters<typeof stability>[0]["data"]);

self.onmessage = ({data}: MessageEvent<Task>) => {
  switch(data.view){
    case "trace": return trace({data});
    case "scale": return scale({data});
    case "modes": return modes({data});
    case "wiring": return wiring({data});
    case "histories": return histories({data});
    case "propagation": return propagation({data});
    case "contracts": return contracts({data});
    case "merge": return merge({data});
    case "diagnose": return diagnose({data});
    case "match": return response({data});
    case "limits": return limits({data});
    case "signals": return signals({data});
    case "joint": return joint({data});
    case "policy": return policy({data});
    case "switching": return switching({data});
    case "stability": return stability({data});
    default: throw Error("Unknown control analysis.");
  }
};

self.postMessage(ready);
