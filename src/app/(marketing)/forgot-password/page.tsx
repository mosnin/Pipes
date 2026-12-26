import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { resolveAuthMode } from "@/lib/auth";
import { AuthFrame } from "@/components/marketing/auth-frame";
import { ForgotPasswordForm } from "@/components/marketing/password-forms";

/* ==========================================================================
   GATE, /forgot-password. Shell suppressed, like /login.

   One field. The answer is the same whether or not the email has an
   account, so the page never tells anyone who signs in to Fabric1.
   ========================================================================== */

export const metadata: Metadata = {
  title: "Reset your password",
  description: "Get a link to set a new Fabric1 password.",
};

export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  if (resolveAuthMode() !== "password") redirect("/login");
  return (
    <AuthFrame
      title="Reset your password"
      subtitle="Enter the email you sign in with and we'll send a link to set a new one."
      footer={
        <>
          Remembered it?{" "}
          <Link href="/login" className="t-link focus-ring-canvas rounded-2 focus-visible:outline-none">
            Log in
          </Link>
        </>
      }
    >
      <ForgotPasswordForm />
    </AuthFrame>
  );
}
