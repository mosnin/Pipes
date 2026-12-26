import { ClientAppShell } from "@/components/shell/app-shell";
import { isVerifiedOperator } from "@/lib/admin/access";
import { getServerApp } from "@/lib/composition/server";

export async function AppShell({ children }: { children: React.ReactNode }) {
  const { identity, ctx } = await getServerApp();
  return (
    <ClientAppShell
      user={{ name: identity.name, email: identity.email }}
      workspaceId={ctx.workspaceId}
      actorId={ctx.actorId}
      role={ctx.role}
      workspaceLabel={ctx.workspaceName || "Workspace"}
      plan={String(ctx.plan)}
      isAdmin={isVerifiedOperator(identity)}
    >
      {children}
    </ClientAppShell>
  );
}
