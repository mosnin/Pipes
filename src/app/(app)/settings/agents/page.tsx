import type { Metadata } from "next";
import { ConnectAgentView } from "@/components/connections/connect-agent-view";
import { getServerApp } from "@/lib/composition/server";
import { gatewayBase } from "@/lib/admetos/config";
import { listSkills } from "@/lib/skills/catalog";

export const metadata: Metadata = { title: "Connect an agent" };

export default async function ConnectAgentPage() {
  const { identity } = await getServerApp();
  return <ConnectAgentView base={gatewayBase()} org={identity.orgSlug} skills={listSkills().map((s) => ({ name: s.name, description: s.description }))} />;
}
