/**
 * Bundles one entry of the Admetos contracts package into a single ESM file and imports it. The
 * package imports its siblings as `./x.js`, so it does not load as-is; rolldown (Vite's bundler,
 * already installed with Vitest) resolves those.
 */
export async function importBundled(entry: string, outfile: string): Promise<any> {
  const { build } = await import("rolldown");
  await build({ input: entry, platform: "node", logLevel: "silent", output: { file: outfile, format: "esm" } });
  return import(/* @vite-ignore */ outfile);
}
