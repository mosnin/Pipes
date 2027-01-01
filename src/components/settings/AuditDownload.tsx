"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Download } from "@/components/ui/icon";
import { apiErrorMessage } from "@/components/shell/api-error";

const endpoint = "/api/settings/audit/evidence";
type Info = { available: false } | { available: true; workspaceId: string; kid: string; publicKey: string };
type Options = { query: URLSearchParams; onClose: () => void };
function Options({ query, onClose }: Options) {
  const [info, setInfo] = useState<Info>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { cache: "no-store", signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error();
      setInfo(await response.json());
    }).catch(() => { if (!controller.signal.aborted) setError("Could not check signing availability."); });
    return () => controller.abort();
  }, []);
  async function save() {
    if (!info?.available || busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const res = await fetch(endpoint, { method: "POST", headers: {
        "Content-Type": "application/json", "X-Fabric1-Workspace": info.workspaceId, "X-Fabric1-Key": info.kid
      }, body: JSON.stringify(Object.fromEntries(query)) });
      if (!res.ok) {
        setError(apiErrorMessage(await res.json().catch(() => null), "Could not export this range. Try a smaller interval."));
        return;
      }
      if (res.headers.get("X-Fabric1-Key") !== info.kid || !res.headers.get("Content-Type")?.startsWith("application/jose")) {
        setError("The signing configuration changed. Reopen the export and check the fingerprint.");
        return;
      }
      const link = document.createElement("a");
      const filename = res.headers.get("Content-Disposition")?.match(/filename="(fabric1-audit-[0-9a-f-]+\.jws)"/)?.[1];
      link.download = filename || "fabric1-audit.jws";
      const url = URL.createObjectURL(await res.blob());
      link.href = url;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 15000);
      const count = Number(res.headers.get("X-Fabric1-Events"));
      setMessage("Signed " + count.toLocaleString() + (count === 1 ? " event." : " events.") + " Verify the file before archiving it.");
    } catch { setError("The download failed. Reopen the export to retry."); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Export activity</DialogTitle>
        <DialogDescription>{query.size ? "Uses the filters on your audit log." : "Includes all retained activity for this workspace, within the limits below."}</DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col gap-4">
        <section className="grid gap-2">
          <h3 className="t-body-medium text-ink">Spreadsheet</h3>
          <p className="t-caption text-ink-3">Up to 500 recent events with internal IDs and original metadata. Keep this file private.</p>
          <div><Button variant="secondary" size="sm" asChild>
            <a href={"/api/settings/audit?" + new URLSearchParams([...query, ["format", "csv"]])}>Export CSV</a>
          </Button></div>
        </section>
        <section className="grid gap-2">
          <h3 className="t-body-medium text-ink">Signed record</h3>
          <p className="t-caption text-ink-3">Up to 10,000 events. Includes event IDs and grant decisions. People and targets have file-local references. Raw metadata stays in Fabric1.</p>
          {info?.available ? <>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 t-caption">
              <dt className="text-ink-3">Workspace</dt><dd className="t-mono-hash break-all">{info.workspaceId}</dd>
              <dt className="text-ink-3">Key fingerprint</dt><dd className="t-mono-hash break-all">{info.kid}</dd>
            </dl>
            <p className="t-caption text-ink-3">Verify this SHA-256 fingerprint with your operator separately. Keep a trusted copy of the public key.</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <a className="t-caption underline underline-offset-2" download="fabric1-audit.pem"
                href={"data:application/x-pem-file;charset=utf-8," + encodeURIComponent(info.publicKey)}>Public key</a>
              <a className="t-caption underline underline-offset-2" download="verify-audit.mjs" href="/verify-audit.mjs">Offline verifier</a>
            </div>
            <code className="t-mono-hash break-words">node verify-audit.mjs file.jws fabric1-audit.pem {info.workspaceId}</code>
          </> : info ? <p className="t-caption text-ink-2">An operator must configure audit signing before this workspace can export signed records.</p>
            : !error && <p className="t-caption text-ink-3">Checking signing availability…</p>}
        </section>
        {message && <p role="status" className="t-caption text-ink-2">{message}</p>}
        {error && <p role="alert" className="t-caption text-critical-text">{error}</p>}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" disabled={busy} onClick={onClose}>Done</Button>
        {info?.available && <Button variant="primary" onClick={() => void save()} loading={busy} disabled={busy}>Download signed record</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

export function AuditDownload({ query }: { query: URLSearchParams }) {
  const [open, setOpen] = useState(false);
  return <>
    <Button onClick={() => setOpen(true)} size="sm"><Download aria-hidden="true" />Export</Button>
    {open && <Options query={query} onClose={() => setOpen(false)} />}
  </>;
}
