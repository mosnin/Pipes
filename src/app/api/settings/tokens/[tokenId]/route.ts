import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerApp } from "@/lib/composition/server";
import { success } from "@/lib/api/response";
import { apiError } from "@/lib/api/errors";

const revision = z.number().int().nonnegative();
const command = z.union([
  z.strictObject({ action: z.enum(["pause", "resume"]), revision }),
  z.strictObject({ action: z.literal("review"), revision, days: z.union([z.literal(7), z.literal(30), z.literal(90)]) })
]);

export async function PATCH(request: Request, { params }: { params: Promise<{ tokenId: string }> }) {
  try {
    const { tokenId } = await params;
    const { ctx, services } = await getServerApp();
    const change = command.parse(await request.json());
    return NextResponse.json(success(await services.protocol.changeGrant(ctx, tokenId, change)),
      { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return apiError(error);
  }
}
