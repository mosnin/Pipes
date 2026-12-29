import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, dirname, sep } from "node:path";

/** Inspect the files that Next includes in each server function. Count file
 * sizes once across routes. Never print the contents of unreadable, local,
 * or unrelated files. This is packaging evidence, not a runtime health test. */
const catalogRoutes = [
  "api/skills/route", "api/mcp/route", "api/runs/[runId]/route", "preview/page",
  "(app)/agents/page", "(app)/loops/[loopId]/page", "(app)/settings/agents/page", "(app)/settings/tokens/page"
];
const clientFiles = ["integrations/fabric1/client.mjs", "integrations/fabric1/assignment.mjs", "integrations/fabric1/signals.mjs", "integrations/fabric1/repairs.mjs", "integrations/fabric1/outages.mjs", "integrations/fabric1/work-mix.mjs", "integrations/fabric1/repair-metrics.mjs", "integrations/fabric1/clocks.mjs", "integrations/fabric1/observations.mjs", "integrations/fabric1/watch.mjs", "integrations/fabric1/fleet.mjs", "integrations/fabric1/study.mjs", "integrations/fabric1/batch.mjs", "integrations/fabric1/metrics.mjs", "integrations/fabric1/README.md"];

export function auditRoutes(traces: Map<string,Set<string>>, skills:string[]) {
  const allowed = new Set([...skills, ...clientFiles]);
  const files = new Set<string>();
  const missing = [];
  let skillRoutes = 0;
  for (const [route, refs] of traces) {
    for (const ref of refs) files.add(ref);
    const loadsSkills=[...refs].some(x=>x.startsWith("src/skills/"));
    if (loadsSkills) skillRoutes++;
    if (!catalogRoutes.includes(route) && !loadsSkills) continue;
    const required = route==="api/skills/route" ? [...allowed] : skills;
    const absent = required.filter(x=>!refs.has(x)).length;
    if(absent) missing.push({route,absent});
  }
  const missingRoutes=catalogRoutes.filter(x=>!traces.has(x));
  const unrelated=[...files].filter(x=>!x.startsWith("node_modules/") && !x.startsWith(".next/server/") &&
    !x.startsWith(".next/static/") && !allowed.has(x)).length;
  return {routes:traces.size, files:files.size, skills:skills.length, skillRoutes, unrelated, missingRoutes, missing};
}

export function checkPackage(base=process.cwd()) {
  const root=resolve(base,".next/server/app");
  const paths=readdirSync(root,{recursive:true,encoding:"utf8"}).filter(f=>f.endsWith(".js.nft.json"));
  const skills=readdirSync(join(base,"src/skills"),{withFileTypes:true}).filter(f=>f.isDirectory())
    .map(f=>"src/skills/"+f.name+"/SKILL.md");
  const traces=new Map<string,Set<string>>();
  const files=new Set<string>();
  const normalized=(p:string)=>p.split(sep).join("/");
  for (const name of paths) {
    const path=resolve(root,name);
    const entries=JSON.parse(readFileSync(path,"utf8")).files;
    if(!Array.isArray(entries)||entries.some(x=>typeof x!=="string")) throw new Error("Invalid file trace.");
    const refs=new Set<string>();
    for (const entry of entries) {
      const ref=normalized(relative(base,resolve(dirname(path),entry)));
      refs.add(ref);files.add(ref);
    }
    traces.set(normalized(name.slice(0,-".js.nft.json".length)),refs);
  }
  const evidence=auditRoutes(traces,skills);
  let bytes=0,missingFiles=0;
  for (const path of files) {
    if (path.startsWith("../")) continue;
    const file=statSync(resolve(base,path),{throwIfNoEntry:false});
    if(file?.isFile())bytes+=file.size;
    else missingFiles++;
  }
  const ok=!!skills.length&&!missingFiles&&!evidence.missingRoutes.length&&!evidence.missing.length&&!evidence.unrelated;
  return {ok,...evidence,missingFiles,bytes};
}
