import {rolldown} from "rolldown";
import {shareElements} from "./elements.mjs";
import {createJiti} from "jiti";
import {dirname,resolve,relative,isAbsolute,sep} from "node:path";
import {fileURLToPath} from "node:url";

const root=resolve("src");
const parts=fileURLToPath(new URL(".",import.meta.url));
const adapters=new Map(["dynamic","link","navigation"].map(n=>["next/"+n,resolve(parts,n+".mjs")]));
const privateData="\0preview-data",style="\0preview-style";

function inside(path){
  const rel=relative(root,path);
  return !isAbsolute(rel)&&rel!==".."&&!rel.startsWith(".."+sep);
}

function publicData(){
  // Match the props in src/app/preview/page.tsx. Only the public descriptors
  // cross this boundary. The server modules cannot enter a browser bundle.
  const load=createJiti(import.meta.url,{alias:{"@":root,"server-only":resolve("node_modules/server-only/empty.js")}});
  const {accessCatalog}=load(resolve(root,"lib/mcp/tools"));
  const {assignmentBook}=load(resolve(root,"lib/skills/assignments"));
  const book=assignmentBook(),catalog=accessCatalog();
  if(!catalog.length||!Object.keys(book.skills).length||
     catalog.some(v=>!Object.hasOwn(book.tools,v.name)))throw Error("Missing public tool metadata.");
  return JSON.stringify({book,catalog}).replaceAll("<","\\u003c");
}

function isolatedPreview(data,workers){
  return {
    name:"isolated-preview",
    renderChunk:shareElements,
    resolveId(id,importer){
      if(adapters.has(id))return adapters.get(id);
      if(id==="preview:catalog"&&importer===resolve(parts,"client.mjs"))return privateData;
      // The production CSS collector below handles style imports, including
      // panels behind dynamic imports. Keep each script in a single browser graph.
      if(id.endsWith(".css"))return style;
      if(id==="server-only"||id.startsWith("node:")||id.startsWith("next/"))
        throw Error("A server import reached the standalone preview. Check "+id+" in "+importer);
    },
    load(id){
      if(id===privateData)return "export default "+data;
      if(id===style)return "export default {}";
    },
    transform(code,id){
      if(!inside(id))return;
      if(/^app[\\/]api[\\/]|^lib[\\/](repositories|auth)[\\/]/.test(relative(root,id)))
        throw Error("Private implementation reached the standalone preview.");
      if(!code.includes("new Worker"))return;
      const rewritten=code.replace(
        /new Worker\(\s*new URL\(\s*["'](\.[^"']+\.ts)["']\s*,\s*import\.meta\.url\s*\)/g,
        (_,path)=>{
          const entry=resolve(dirname(id),path);
          if(!inside(entry))throw Error("Worker outside app sources.");
          if(!workers.has(entry))workers.set(entry,this.emitFile({type:"chunk",id:entry}));
          return "new Worker(import.meta.ROLLUP_FILE_URL_"+workers.get(entry);
        });
      if(/new Worker\(\s*(?!\s*import\.meta\.ROLLUP_FILE_URL_)/.test(rewritten))
        throw Error("Unknown worker constructor in "+id);
      return rewritten;
    }
  };
}

export async function scripts(){
  const data=publicData(), workers=new Map();
  const build=await rolldown({
    input:{main:resolve(parts,"client.mjs")},platform:"browser",
    resolve:{alias:{"@":root}},tsconfig:"tsconfig.json",
    transform:{define:{"process.env.NODE_ENV":'"production"'}},
    plugins:[isolatedPreview(data,workers)],
    onLog(level,log,report){
      // Every module here is already on the client. A statically imported
      // dependency may also be loaded by another, lazy view.
      if(log.code==="MODULE_LEVEL_DIRECTIVE"&&log.message.includes("use client"))return;
      if(log.code==="INEFFECTIVE_DYNAMIC_IMPORT")return;
      if(level==="warn"&&log.code!=="PLUGIN_TIMINGS")throw Error(log.message);
      report(level,log);
    }
  });
  try{
    const result=await build.generate({
      format:"esm",minify:true,entryFileNames:"[name]-[hash].js",chunkFileNames:"c-[hash].js"
    });
    const output=result.output;
    const files=new Map();
    for(const c of output){
      if(c.type!=="chunk"||!/^[-a-zA-Z0-9_]+\.js$/.test(c.fileName)||
         c.code.includes("import.meta.ROLLUP_FILE_URL_")||c.code.includes("process.env."))
        throw Error("Unexpected file in preview build.");
      files.set(c.fileName,c);
    }
    for(const c of output)for(const file of [...c.imports,...c.dynamicImports,...(c.referencedFiles??[])]){
      if(!files.has(file))throw Error("Missing preview asset "+file);
    }
    // ReferencedFiles is optional in Rolldown. Verify worker destinations
    // separately from static imports and dynamic imports, including reused workers.
    for (const path of workers.keys()) {
      const worker=output.find(c=>c.facadeModuleId===path);
      if(!worker||!output.some(c=>c.code.includes(worker.fileName)))
        throw Error("Worker is missing or unreferenced: "+relative(root,path));
    }
    const entry=output.find(c=>c.isEntry&&c.facadeModuleId===resolve(parts,"client.mjs"));
    if(!entry)throw Error("Missing preview entry point.");
    const preload=new Set();
    function visit(chunk){
      if(preload.has(chunk.fileName))return;
      preload.add(chunk.fileName);
      for(const name of chunk.imports)visit(files.get(name));
    }
    visit(entry);
    preload.delete(entry.fileName);
    return {entry:entry.fileName,preload:[...preload],files,workers:[...workers.keys()]};
  }finally{await build.close();}
}
