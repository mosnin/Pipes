import { accessCatalog } from "@/lib/mcp/tools";
import TokensSettingsPage from "./token-settings";

export default function Page() {
  return <TokensSettingsPage catalog={accessCatalog()} />;
}
