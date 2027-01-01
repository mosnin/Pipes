import { Agents } from "@/components/cloud/agents";
import { LiveCloud } from "@/components/cloud/data";
import { listSkills } from "@/lib/skills/catalog";

export const metadata = { title: "Agents" };
export default function Page() {
  return <LiveCloud><div className="cloud"><Agents skills={listSkills().map(({ name, description }) => ({ name, description }))} /></div></LiveCloud>;
}
