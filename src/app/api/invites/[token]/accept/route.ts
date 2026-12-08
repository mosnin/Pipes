import { NextResponse } from "next/server";
import { getServerApp } from "@/lib/composition/server";
import { failure, success } from "@/lib/api/response";
import { HttpError, apiError } from "@/lib/api/errors";
import { EMAIL_UNVERIFIED } from "@/lib/invites/accept";

type Params = { params: Promise<{ token: string }> };

export async function POST(_: Request, { params }: Params) {
  try {
    const { ctx, services, identity } = await getServerApp();
    const { token } = await params;
    // Who is accepting comes from the identity provider's session, never from the request.
    if (!identity.emailVerified) throw new HttpError(403, "email_unverified", EMAIL_UNVERIFIED, { email: identity.email });
    await services.collaboration.acceptInvite(ctx, token, { email: identity.email, emailVerified: identity.emailVerified });
    return NextResponse.json(success({ ok: true }));
  } catch (error) {
    return apiError(error);
  }
}
