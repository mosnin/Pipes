/**
 * Guard: every icon in Pipes is a Jiggicon, imported from
 * `@/components/ui/icon`, and sparkle and lightning icons are banned
 * (docs/DESIGN.md, Iconography; anti-slop.md, rule 9 exception).
 *
 * The drawings are built into `src/components/jiggicons/` from
 * jiggicons.icons.json by scripts/sync-jiggicons.mjs. This fails `npm test` on:
 * 1. an import from any other icon library;
 * 2. an import from the Jiggicons packages or the generated folder anywhere but
 *    the wrapper and the sound preference (src/lib/sounds.ts);
 * 3. a sparkle, magic, wand, lightning, zap, flash, thunder or bolt icon, in
 *    the manifest or in an import;
 * 4. the emoji ✨ ⚡ 🪄 🌟 💫 in app source;
 * 5. any import from stick-it-up: Pipes has no stickers (the sparkle trio
 *    was sparkle imagery and the star burst a character), and a sticker kind
 *    that names a sparkle.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const src = join(root, "src");

const WRAPPER = "components/ui/icon.tsx";
const RUNTIME_ALLOWED = [WRAPPER, "lib/sounds.ts"];
const SKIP = ["components/jiggicons/"];

const OTHER_ICON_LIBRARY =
  /(?:from\s*|import\s*\(\s*|require\s*\(\s*)["'](lucide-react(?:-native)?|@tabler\/[^"']+|@phosphor-icons\/[^"']+|react-icons(?:\/[^"']*)?|@heroicons\/[^"']+|@hugeicons\/[^"']+|hugeicons-react|@radix-ui\/react-icons|@expo\/vector-icons|@keyline-icons\/[^"']+|@remixicon\/[^"']+)["']/;
const JIGGICONS_DIRECT = /(?:from\s*|import\s*\(\s*)["'](jiggicons(?:-react)?(?:\/[^"']*)?|@\/components\/jiggicons(?:\/[^"']*)?)["']/;
const BANNED_NAME = /sparkle|magic|wand|lightning|zap|flash|thunder|bolt/i;
const BANNED_EMOJI = /[✨⚡\u{1FA84}\u{1F31F}\u{1F4AB}]/u;
const ICON_SOURCE = /^(@\/components\/ui\/icon|jiggicons(?:-react)?(?:\/.*)?|@\/components\/jiggicons(?:\/.*)?)$/;
const STICKERS = /(?:from\s*|import\s*\(\s*|require\s*\(\s*)["'](stick-it-up(?:\/[^"']*)?)["']/;
const BANNED_STICKER_KIND = /\bkind\b[^\n]*["'`][^"'`]*(?:sparkle|magic|wand|lightning|zap|flash|thunder|bolt)/i;

export function iconViolations(rel: string, source: string): string[] {
  const out: string[] = [];
  source.split("\n").forEach((line, i) => {
    const lib = OTHER_ICON_LIBRARY.exec(line);
    if (lib) out.push(`${rel}:${i + 1}: imports ${lib[1]}; use @/components/ui/icon`);
    const direct = JIGGICONS_DIRECT.exec(line);
    if (direct && !RUNTIME_ALLOWED.includes(rel)) out.push(`${rel}:${i + 1}: imports ${direct[1]}; use @/components/ui/icon`);
    if (BANNED_EMOJI.test(line)) out.push(`${rel}:${i + 1}: banned emoji`);
    const sticker = STICKERS.exec(line);
    if (sticker) out.push(`${rel}:${i + 1}: imports ${sticker[1]}; Pipes has no stickers`);
    if (BANNED_STICKER_KIND.test(line)) out.push(`${rel}:${i + 1}: banned sparkle sticker`);
  });
  for (const m of source.matchAll(/(?:import|export)\s+(?:type\s+)?(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s*["']([^"']+)["']/g)) {
    const from = m[3]!;
    if (!ICON_SOURCE.test(from) && !OTHER_ICON_LIBRARY.test(`from "${from}"`)) continue;
    const names = [m[1] ?? "", ...(m[2] ?? "").split(",").map((n) => n.trim().replace(/^type\s+/, "").split(/\s+as\s+/))].flat();
    for (const name of names) if (name && BANNED_NAME.test(name)) out.push(`${rel}: imports the banned icon ${name}`);
  }
  return out;
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(tsx?|jsx?|mdx|css)$/.test(name) ? [p] : [];
  });
}

describe("icons are Jiggicons", () => {
  it("catches another icon library, a direct import, a banned icon and a banned emoji", () => {
    expect(iconViolations("components/x.tsx", 'import { Check } from "lucide-react";')).toHaveLength(1);
    expect(iconViolations("components/x.tsx", 'import { Checkmark } from "@/components/jiggicons";')).toHaveLength(1);
    expect(iconViolations("components/x.tsx", 'import { Sparkles } from "@/components/ui/icon";')).toHaveLength(1);
    expect(iconViolations(WRAPPER, 'export { Zap } from "@/components/jiggicons";')).toHaveLength(1);
    expect(iconViolations("components/x.tsx", 'const label = "New ⚡";')).toHaveLength(1);
    expect(iconViolations("components/x.tsx", 'import { SparkleTrioSticker } from "stick-it-up";')).toHaveLength(1);
    expect(iconViolations("components/x.tsx", '<Sticker kind={late ? "star-burst" : "sparkle-trio"} />')).toHaveLength(1);
    expect(iconViolations("components/x.tsx", 'import { StarBurstSticker } from "stick-it-up";')).toHaveLength(1);
    expect(iconViolations("components/x.tsx", 'const S = await import("stick-it-up");')).toHaveLength(1);
    expect(iconViolations("components/x.tsx", 'import { Checkmark } from "@/components/ui/icon";')).toEqual([]);
  });

  it("app source uses no other icon set, no banned icon and no banned emoji", () => {
    const offenders = files(src)
      .map((f) => relative(src, f))
      .filter((rel) => !SKIP.some((s) => rel.startsWith(s)))
      .flatMap((rel) => iconViolations(rel, readFileSync(join(src, rel), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("the manifest names no banned icon and the package has no other icon set", () => {
    const manifest = JSON.parse(readFileSync(join(root, "jiggicons.icons.json"), "utf8")) as { dir: string; icons: string[] };
    expect(manifest.dir).toBe("src/components/jiggicons");
    expect(manifest.icons.filter((id) => BANNED_NAME.test(id))).toEqual([]);
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(deps).toContain("jiggicons-react");
    expect(deps.filter((d) => OTHER_ICON_LIBRARY.test(`from "${d}"`))).toEqual([]);
    expect(deps.filter((d) => STICKERS.test(`from "${d}"`))).toEqual([]);
  });

  it("never commits the licensed drawings", () => {
    expect(readFileSync(join(root, ".gitignore"), "utf8")).toMatch(/^\/src\/components\/jiggicons\/$/m);
  });
});
