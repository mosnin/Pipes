import { LiveCloud } from "@/components/cloud/data";
import { SystemsView } from "@/components/cloud/systems";

export const metadata = { title: "Systems" };
export default function Page() {
  return <LiveCloud><div className="cloud"><SystemsView /></div></LiveCloud>;
}
