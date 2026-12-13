"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { callApi } from "@/components/runs/run-format";

/** Replays the finished runs through the design as it stands, then opens the result. */
export function ReplayButton({ systemId, disabled }: { systemId: string; disabled?: boolean }): ReactNode {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function replay() {
    setBusy(true);
    const result = await callApi<{ replay: { id: string } }>(`/api/systems/${encodeURIComponent(systemId)}/replays`, { method: "POST", body: {} });
    setBusy(false);
    if (!result.ok) {
      toast(result.message, { tone: "error" });
      return;
    }
    router.replace(`/systems/${encodeURIComponent(systemId)}/observed?replay=${encodeURIComponent(result.data.replay.id)}`, { scroll: false });
    router.refresh();
  }
  return (
    <Button variant="primary" size="sm" loading={busy} disabled={disabled || busy} onClick={replay}>
      Replay the design
    </Button>
  );
}
