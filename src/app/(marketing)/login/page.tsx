import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthFrame } from "@/components/marketing/auth-frame";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { PasswordLoginForm, ProviderSignInButton } from "@/components/marketing/password-forms";
import { resolveAuthMode } from "@/lib/auth";
import { safeReturnTo } from "@/lib/auth/session";
import { ADMETOS_LOGIN_PATH } from "@/lib/admetos/config";

/* ==========================================================================
   GATE, /login. Shell suppressed, as Company OS's /signin is.

   Fabric1 signs in through its identity provider, so this page holds one
   action and nothing else. When a sign-in attempt comes back with
   `?error=`, the reason is printed above it.
   ========================================================================== */

export const metadata: Metadata = {
  title: "Log in",
  description: "Log in to your Fabric1 workspace.",
};

const ERROR_MESSAGES: Record<string, string> = {
  auth_not_configured: "Sign-in isn't configured on this deployment yet.",
  workspace_removed: "Your membership ended. Choose a workspace you can access in Admetos.",
  invalid_login_state: "That sign-in attempt expired or didn't match. Please try again.",
  token_exchange_failed: "We couldn't complete sign-in with the identity provider. Please try again.",
  profile_fetch_failed: "We couldn't load your profile from the identity provider. Please try again.",
  profile_incomplete: "Your identity provider didn't share an email address, which Fabric1 needs to sign you in.",
  session_idle: "You were signed out after a period without use, as your workspace asks. Sign in again.",
  session_expired: "Sessions last 7 days at most. Sign in again."
};

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; returnTo?: string; reset?: string }> }) {
  const { error, returnTo, reset } = await searchParams;
  const passwordMode = resolveAuthMode() === "password";
  const message = error ? ERROR_MESSAGES[error] ?? "Sign-in failed. Please try again." : undefined;
  if (resolveAuthMode() === "unconfigured") {
    return (
      <AuthFrame title="Sign in" subtitle="Fabric1 uses your Admetos account.">
        <Banner role="critical" title="Sign-in is unavailable">
          Ask your workspace administrator to finish connecting Admetos Accounts.
        </Banner>
      </AuthFrame>
    );
  }
  if (resolveAuthMode() === "admetos") {
    if (!error) redirect(`${ADMETOS_LOGIN_PATH}?returnTo=${encodeURIComponent(safeReturnTo(returnTo))}`);
    if (error === "link" || error === "legacy_session") {
      return <AuthFrame title="Connect your existing account" subtitle="Keep the same Fabric1 identity when you move to Admetos.">
        <div className="flex flex-col gap-4">
          <p className="t-body">Use the browser where you signed in to Fabric1, then confirm the same verified email in Admetos. Connecting ends earlier Fabric1 sessions and revokes agent tokens you issued.</p>
          {error === "legacy_session" && <Banner role="caution" title="Account confirmation unavailable">
            Check that the original session is still active. If it has expired, ask your workspace owner for a verified migration.
          </Banner>}
          <form method="post" action={ADMETOS_LOGIN_PATH + "?intent=link"}>
            <Button type="submit" size="lg" className="w-full">Connect through Admetos</Button>
          </form>
          <Button asChild variant="secondary"><a href={ADMETOS_LOGIN_PATH + "?switch=workspace"}>Use another Admetos account</a></Button>
        </div>
      </AuthFrame>;
    }
    return (
      <AuthFrame title="Sign in" subtitle="Use your Admetos account to continue to Fabric1.">
        <div className="flex flex-col gap-4">
          {message ? (
            <div role="alert">
              <Banner role="critical" title="Sign-in didn't finish">
                {message}
              </Banner>
            </div>
          ) : null}
          <Button asChild variant="primary" size="lg" className="w-full">
            <a href={`${ADMETOS_LOGIN_PATH}?returnTo=${encodeURIComponent(safeReturnTo(returnTo))}`}>Continue with Admetos</a>
          </Button>
        </div>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame
      title="Sign in"
      subtitle="Continue to Fabric1."
      footer={
        <>
          No account?{" "}
          <Link href="/signup?source=login" className="t-link focus-ring-canvas rounded-2 focus-visible:outline-none">
            Create one
          </Link>
        </>
      }
    >
      {reset === "done" ? (
        <div className="mb-4" aria-live="polite">
          <Banner role="positive" title="Your password is changed">
            Every session was signed out. Log in with your new password.
          </Banner>
        </div>
      ) : null}
      {passwordMode ? (
        <PasswordLoginForm returnTo={safeReturnTo(returnTo)} initialError={message} />
      ) : (
        <div className="flex flex-col gap-4">
          {message ? (
            <div role="alert">
              <Banner role="critical" title="Sign-in didn't finish">
                {message}
              </Banner>
            </div>
          ) : null}
          <ProviderSignInButton callbackURL={safeReturnTo(returnTo)} />
        </div>
      )}
    </AuthFrame>
  );
}
