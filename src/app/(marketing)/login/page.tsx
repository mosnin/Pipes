import Link from "next/link";
import { Button, Card, PageHeader } from "@/components/ui";
import { ADMETOS_LOGIN_PATH, isAdmetosEnabled } from "@/lib/admetos/config";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (isAdmetosEnabled()) {
    const { error } = await searchParams;
    return (
      <div>
        <PageHeader title="Sign in" />
        <Card>
          {error ? <p role="alert">Sign-in failed.</p> : null}
          <a className="btn" href={`${ADMETOS_LOGIN_PATH}?returnTo=/dashboard`}>Continue with Admetos</a>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Login" subtitle="Authenticate through Auth0 in production, mock identity in local mode." />
      <Card>
        <p>Pipes uses Auth0 behind an internal auth boundary. In mock mode this button creates a local session.</p>
        <Link href="/api/auth/login?returnTo=/dashboard">
          <Button>Continue</Button>
        </Link>
        <p>Need an account? <Link href="/signup">Create one</Link>.</p>
      </Card>
    </div>
  );
}
