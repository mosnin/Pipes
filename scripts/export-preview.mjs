import { cp, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { scripts } from "./preview/bundle.mjs";
import { render } from "./preview/render.mjs";

// The production Next.js app keeps its own runtime. Ship a separate browser
// build of just the sample with relative modules, workers and local fonts.
const bundle = await scripts();
const { html, css, sheet, fonts } = await render(bundle, process.env.PREVIEW_PATH);
const staging = await mkdtemp(resolve(".preview-export-"));
try {
  const chunks = resolve(staging, "_next/static/chunks");
  const media = resolve(staging, "_next/static/media");
  await mkdir(chunks, { recursive: true });
  await mkdir(media, { recursive: true });
  for (const [name, chunk] of bundle.files) await writeFile(resolve(chunks, name), chunk.code);
  for (const font of fonts) await cp(resolve(".next/static/media", font), resolve(media, font));
  await writeFile(resolve(chunks, sheet), css);
  await writeFile(resolve(staging, "index.html"), html);
  await cp(resolve("src/app/icon.svg"), resolve(staging, "icon.svg"));
  await rm(resolve("out"), { recursive: true, force: true });
  await rename(staging, resolve("out"));
  console.log("Standalone sample built with", bundle.files.size, "modules and", fonts.size, "fonts.");
} finally {
  await rm(staging, { recursive: true, force: true });
}
