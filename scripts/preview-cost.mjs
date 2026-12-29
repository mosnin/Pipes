// Run after npm run build:preview. Count each referenced file only once.
// Include noModule fallbacks and preloads here. An individual browser can
// request fewer files. Archive bytes estimate tar padding before directories.
import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";

const root = process.argv[2] ?? "out";
const html = await readFile(join(root,"index.html"),"utf8");
const entry = new Set(["index.html","icon.svg"]);
for (const [, url] of html.matchAll(/<(?:script|link)\s[^>]*?(?:href|src)="([^"?]+)/g)) {
  const pos = url.indexOf("/_next/");
  if (pos >= 0) entry.add(url.slice(pos+1));
}
const paths = (await readdir(root,{recursive:true,withFileTypes:true})).filter(d=>d.isFile())
  .map(d=>relative(root,join(d.parentPath,d.name)).replaceAll("\\","/"));
if (entry.size < 3 || [...entry].some(p=>!paths.includes(p))) throw Error("Incomplete static preview.");
const metrics = () => ({files:0,bytes:0,gzip:0});
const initial = metrics(), scripts = metrics(), styles = metrics(), deferred = metrics();
let archive = 0;
for (const p of paths) {
  const bytes = await readFile(join(root,p));
  const compressed = gzipSync(bytes,{level:6}).length;
  archive += 512*(1 + Math.ceil(bytes.length/512));
  function add(record) {
    ++record.files;
    record.bytes += bytes.length;
    record.gzip += compressed;
  }
  if (entry.has(p)) {
    add(initial);
    if (p.endsWith(".js")) add(scripts);
    if (p.endsWith(".css")) add(styles);
  } else add(deferred);
}
// Audit entry performance separately from the size of a complete offline copy.
// The docs build pins the exact inflated tar length and digest. The release
// process checks its actual tar.gz independently of these per-asset estimates.
const MiB=1024**2;
const headroom=8192; // directories, end marker and padding
const target=6*MiB-headroom;
const limits={
  entry:3*MiB,scriptEntry:2300*1024,entryGzip:MiB,
  allGzip:Math.floor(2.5*MiB),maxArchive:7*MiB-headroom
};
const measured={
  entry:initial.bytes,scriptEntry:scripts.bytes,entryGzip:initial.gzip,
  allGzip:initial.gzip+deferred.gzip,maxArchive:archive
};
const exceeded=Object.keys(limits).filter(k=>measured[k]>limits[k]);
const overTarget=Math.max(archive-target,0);
const ok=!exceeded.length;
console.log(JSON.stringify({ok,initial,scripts,styles,deferred,archive,target,overTarget,limits,exceeded},null,2));
if(overTarget) console.warn("Full preview exceeds the 6 MiB target by "+overTarget+" bytes including header allowance.");
if (!ok) process.exitCode = 1;
