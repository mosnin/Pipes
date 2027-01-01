import { assignmentBook } from "@/lib/skills/assignments";
import { LiveCloud } from "@/components/cloud/data";
import { WorkMap } from "@/components/cloud/work-map";

export const metadata = { title: "Graph of work" };
export default function Page() {
  return <LiveCloud><div className="cloud"><WorkMap book={assignmentBook()} /></div></LiveCloud>;
}
