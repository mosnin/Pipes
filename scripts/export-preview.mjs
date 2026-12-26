import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const render = resolve(".next/server/app/preview.html");
// GitHub project pages mount below the repository name. The Sites package lives at /.
const prefix = process.env.PREVIEW_PATH || "";
if (prefix && !/^\/[A-Za-z0-9_-]+$/.test(prefix)) throw new Error("Use a single root-relative path segment for PREVIEW_PATH.");
const html = (await readFile(render, "utf8")).replaceAll("/_next/", prefix + "/_next/").replaceAll("/icon.svg?", prefix + "/icon.svg?")
  // The browser module registry must resolve the same prefix as the script tags.
  .replace("<head>", prefix ? `<head><script>globalThis.TURBOPACK_CHUNK_BASE_PATH="${prefix}/_next/"</script>` : "<head>");
if (!html.includes("Electric drivetrain")) {
  throw new Error("The production build did not prerender the Fabric1 system studio preview.");
}

const staging = await mkdtemp(resolve(".preview-export-"));
try {
  // Only ship the chunks referenced by this prerender and their dependencies.
  // Other routes (including operator screens) have no place in this standalone site.
  const assets = new Set();
  const discover = (body) => {
    for (const match of body.matchAll(/\bstatic\/(?:chunks|media)\/[a-zA-Z0-9_.~-]+\.(?:m?js|css|woff2?|svg|png|webp)\b/g)) {
      assets.add(match[0]);
    }
  };
  discover(html);
  if (!assets.size) throw new Error("The preview has no static dependencies.");
  for (const asset of assets) {
    const source = resolve(".next", asset);
    const target = resolve(staging, "_next", asset);
    await mkdir(dirname(target), { recursive: true });
    await cp(source, target);
    if (/\.(?:js|css)$/.test(asset)) discover(await readFile(source, "utf8"));
  }
  await writeFile(resolve(staging, "index.html"), html);
  await cp(resolve("src/app/icon.svg"), resolve(staging, "icon.svg"));
  await rm(resolve("out"), { recursive: true, force: true });
  await rename(staging, resolve("out"));
} finally {
  await rm(staging, { recursive: true, force: true });
}
