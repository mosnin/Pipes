import { assignmentBook } from "@/lib/skills/assignments";
import { accessCatalog } from "@/lib/mcp/tools";
import TokensSettingsPage from "./token-settings";

export default function Page() {
  return <TokensSettingsPage book={assignmentBook()} catalog={accessCatalog()} />;
}
