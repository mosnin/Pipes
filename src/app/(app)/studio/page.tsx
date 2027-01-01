import { LiveCloud } from "@/components/cloud/data";
import { Studio } from "@/components/studio/studio";

export const metadata = { title: "System studio" };

export default function Page() {
  return <LiveCloud><Studio /></LiveCloud>;
}
