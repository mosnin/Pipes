import { Architecture } from "@/components/cloud/architecture";
import { LiveCloud } from "@/components/cloud/data";

export const metadata = { title: "System graph" };

export default async function Page({ params }: { params: Promise<{ systemId: string }> }) {
  const { systemId } = await params;
  return <LiveCloud><div className="cloud"><Architecture id={systemId} /></div></LiveCloud>;
}
