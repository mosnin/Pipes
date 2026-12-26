import { zipSync, strToU8 } from "fflate";
import { listSkills, renderSkill } from "@/lib/skills/catalog";

// Only the public, version-controlled skill catalog. No accounts, connection values or agent data.
export function GET(request: Request) {
  const name = new URL(request.url).searchParams.get("name");
  const skills = listSkills().filter((s) => name === null || s.name === name);
  if (!skills.length) return Response.json({ error: "Skill not found" }, { status: 404 });
  const files = Object.fromEntries(skills.map((s) => [
    s.name + "/SKILL.md",
    strToU8(["---", "name: " + s.name, "description: " + JSON.stringify(s.description), "metadata:",
      "  version: " + JSON.stringify(s.version), "---", "", renderSkill(s), ""].join("\n"))
  ]));
  const zip = zipSync(files, { level: 6, mtime: new Date("2025-01-01T00:00:00Z") });
  return new Response(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="' + (name ?? "fabric1-skills") + '.zip"',
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
