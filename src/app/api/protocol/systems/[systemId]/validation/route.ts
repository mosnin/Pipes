import { validateGraph } from "@/domain/validation";
import { requireCapability } from "@/lib/protocol/auth";
import { runProtocolRead } from "@/lib/protocol/http";

type Params = { params: Promise<{ systemId: string }> };

export async function GET(request: Request, { params }: Params) {
  const { systemId } = await params;
  return runProtocolRead(request, "systems:validation", async (ctx, services) => {
    requireCapability(ctx, "validation:read", systemId);
    const bundle = await services.systems.getBundle(ctx, systemId);
    return validateGraph(bundle.system.id, bundle.nodes, bundle.pipes);
  });
}
