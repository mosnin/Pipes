import { createJiti } from "jiti";
import { resolve } from "node:path";
const j=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {analyze,size}=await j.import("../src/domain/studio/arrival/game.ts");
let seed=349800;
function next(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed;}
for(const [starts,times] of [
  [[1,2],[2,2]],[[2,2],[2,1]],[[2,1],[2,2]],[[2,1,2],[2,2,1]],
  [[2,2,2],[2,1,1]],[[1,2,1],[2,2,2]],[[1,1],[1,1]]
]){
  const shape={starts,times},n=size(times)*size(starts);
  const count=n<=8?3**n:256;
  for(let code=0;code<count;code++){
    const data=Array.from({length:n},(_,i)=>({
      state:["fail","open","pass"][n<=8?Math.floor(code/3**i)%3:next()%3],
      finish:1+next()%7,score:(next()%27)-13
    }));
    const direction=code%2?"minimum":"maximum";
    const games=analyze(shape,data,direction);
    process.stdout.write(JSON.stringify({shape,data,direction,games})+"\n");
  }
}
