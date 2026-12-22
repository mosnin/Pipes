import Link from "next/link";
import type { ReactNode } from "react";
import { Mark } from "@/components/brand/logo";
import "./account.css";

export function AuthFrame({
  title,
  subtitle,
  children,
  footer,
  width = 384,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}): ReactNode {
  return (
    <main id="main" className="ad-account">
      <section className="ad-panel" aria-labelledby="auth-title">
        <Link href="/" aria-label="Fabric1 home" className="ad-mark">
          <Mark size={30} />
        </Link>
        <div className="mx-auto w-full" style={{ maxWidth: width }}>
          <h1 id="auth-title">{title}</h1>
          {subtitle ? <p>{subtitle}</p> : null}
          <div className="mt-8">{children}</div>
          {footer ? <p className="mt-8 text-[14px] text-muted-foreground">{footer}</p> : null}
        </div>
      </section>
    </main>
  );
}
