import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const render = resolve(".next/server/app/preview.html");
const html = await readFile(render, "utf8");
if (!html.includes("Support triage router")) {
  throw new Error("The production build did not prerender the Fabric1 workflow preview.");
}

const staging = await mkdtemp(resolve(".preview-export-"));
try {
  await mkdir(resolve(staging, "_next"));
  await cp(resolve(".next/static"), resolve(staging, "_next/static"), { recursive: true });
  await writeFile(resolve(staging, "index.html"), html);
  await cp(resolve("src/app/icon.svg"), resolve(staging, "icon.svg"));
  await rm(resolve("out"), { recursive: true, force: true });
  await rename(staging, resolve("out"));
} finally {
  await rm(staging, { recursive: true, force: true });
}
