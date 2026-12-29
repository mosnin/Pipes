import {receive as limits} from "./invariance/worker";
import {receive as signals} from "./signals/worker";
import {receive as joint} from "./joint-controls/worker";
import {receive as policy} from "./adaptive/worker";
import {receive as switching} from "./switching/worker";
import {receive as stability} from "./stability/worker";

export type Task =
  | ({view:"limits"} & Parameters<typeof limits>[0]["data"])
  | ({view:"signals"} & Parameters<typeof signals>[0]["data"])
  | ({view:"joint"} & Parameters<typeof joint>[0]["data"])
  | ({view:"policy"} & Parameters<typeof policy>[0]["data"])
  | ({view:"switching"} & Parameters<typeof switching>[0]["data"])
  | ({view:"stability"} & Parameters<typeof stability>[0]["data"]);

self.onmessage = ({data}: MessageEvent<Task>) => {
  switch(data.view){
    case "limits": return limits({data});
    case "signals": return signals({data});
    case "joint": return joint({data});
    case "policy": return policy({data});
    case "switching": return switching({data});
    case "stability": return stability({data});
    default: throw Error("Unknown control analysis.");
  }
};
