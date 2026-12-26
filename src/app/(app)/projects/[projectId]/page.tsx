import { LiveCloud } from "@/components/cloud/data";
import { ProjectsView } from "@/components/cloud/projects";

export const metadata = { title: "Projects" };
export default function Page() {
  return <LiveCloud><div className="cloud"><ProjectsView /></div></LiveCloud>;
}
