import type { Assembly, Scope } from "../assemble";
import { fail, within, type Family } from "../format";

export function portKey(s:Scope) {
  return JSON.stringify(s.ports.map(p=>JSON.stringify([p.id,p.kind,p.unit??null])).sort());
}

/** An alternative is data, including its nested definitions. A private
 * implementation never receives a port by position or a guessed mapping. */
export function validateFamily(a:Assembly,family:Family,compile:(value:unknown)=>Assembly) {
  const models=new Map<string,Assembly>();
  for(const v of family.variants) {
    if(models.has(v.id)) fail("Duplicate implementation "+v.id+".");
    if(v.model.time.unit!==a.book.time.unit) fail("Choose the same time unit for "+v.id+".");
    if(v.model.scenarios?.length) fail("Use an extracted component without scenario commands for "+v.id+".");
    const model=compile(v.model);
    models.set(v.id,model);
  }
  const paths:string[]=[];
  let choices=0;
  for(const {path,options} of family.slots) {
    if(paths.some(previous=>within(path,previous) || within(previous,path)))
      fail("Choose distinct, non-overlapping replacement positions. Check "+path+".");
    paths.push(path);
    const slot=a.scopes.get(path)??fail("Missing design position "+path+".");
    if(!slot.instance) fail("Select a subsystem inside the root.");
    if(new Set(options).size!==options.length) fail("Choose each alternative only once at "+path+".");
    const key=portKey(slot);
    for(const name of options) {
      const next=models.get(name)??fail("Unknown implementation "+name+".");
      if(++choices>128) fail("Use at most 128 alternatives across positions.");
      if(key!==portKey(next.root)) fail("Match port identifiers, kinds and units on "+name+" and "+path+".");
    }
  }
}
