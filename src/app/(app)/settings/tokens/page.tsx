import { assignmentBook } from "@/lib/skills/assignments";
import { accessCatalog } from "@/lib/mcp/tools";
import TokensSettingsPage from "./token-settings";

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  const { view } = await searchParams;
  return <TokensSettingsPage initialFleet={view === "fleet"} book={assignmentBook()} catalog={accessCatalog()} />;
}
