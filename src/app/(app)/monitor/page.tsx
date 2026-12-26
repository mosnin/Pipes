import { LiveCloud } from "@/components/cloud/data";
import { Monitor } from "@/components/cloud/monitor";

export const metadata = { title: "Monitoring" };
export default function Page() {
  return <LiveCloud><div className="cloud"><Monitor /></div></LiveCloud>;
}
