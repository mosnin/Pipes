import { NextResponse } from "next/server";
import { getServerApp } from "@/lib/composition/server";
import { success } from "@/lib/api/response";
import { feedbackInput } from "@/domain/validation/feedback";
import { boundedJson } from "@/lib/api/body";
import { apiError } from "@/lib/api/errors";

export async function POST(request: Request) {
  try {
    const { ctx, services, identity } = await getServerApp();
    const body = feedbackInput.parse(await boundedJson(request, 32768));
    const created = await services.feedback.create(ctx, {
      ...body,
      userEmail: identity.email
    });
    return NextResponse.json(success(created));
  } catch (error) {
    return apiError(error);
  }
}
