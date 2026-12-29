"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useContext, useRef, useState, type ComponentProps, type ReactNode } from "react";
import useSWR, { useSWRConfig } from "swr";
import type { Version, Report, VersionInfo, ReportInfo } from "@/domain/cloud/catalog";
import type { ProjectInfo, projects } from "@/domain/cloud/projects";
import type { PlanInput } from "@/domain/cloud/plan";
import type { Goal, Study } from "@/domain/cloud/synthesis";
import type { EvalOptions } from "@/domain/cloud/evaluation";
import type { Command } from "@/domain/cloud/runtime";
import type { BenchmarkSpec, BenchmarkInfo, BenchmarkResult } from "@/domain/cloud/benchmark";
import type { Learning } from "@/domain/cloud/learning";
import type { Evidence } from "@/domain/cloud/evidence";
import type { Overview } from "@/domain/cloud/overview";
import { isCloudKey } from "@/components/shell/activity";
import { useShell } from "@/components/shell/preferences";
import { Saved } from "@/components/ui/icon";
import { chime } from "@/lib/sounds";
import { fetcher } from "@/lib/swr";
import { callApi } from "@/components/runs/run-format";

export type ProjectDetail = Awaited<ReturnType<ReturnType<typeof projects>["detail"]>>;
export type Operations = {
  upgrade: [{change: import("@/domain/cloud/upgrade").SaveChange}, {version: VersionInfo; evaluation: ReportInfo}];
  placement: [{ request: import("@/domain/studio/placement/record").Request; policy?: PlanInput["policy"] }, Version];
  coordinate:[{request:import("@/domain/cloud/coordinated/draft").CoordinateRequest},Version];
  reserve:[{request:import("@/domain/cloud/reservations/draft").ReservationRequest},Version];
  timed:[{request:import("@/domain/cloud/timed/protocol").SourceSpec;policy?:PlanInput["policy"]},Version];
  signals:[{request:import("@/domain/cloud/signals/protocol").Spec;policy?:PlanInput["policy"]},Version];
  turns:[{request:import("@/domain/cloud/turn-plan").TurnSpec;policy?:PlanInput["policy"]},Version];
  measurements:[{request:import("@/domain/cloud/measurement-plan").DispatchSpec;policy?:PlanInput["policy"]},Version];
  commission: [{experiment:string;policy?:PlanInput["policy"]},Version];
  feedback: [{spec:import("@/domain/cloud/feedback").Refinement;parent?:string},Version];
  combine: [{spec:import("@/domain/cloud/hierarchy").CompositionInput;parent?:string},Version];
  register: [ { spec: BenchmarkSpec }, BenchmarkInfo ];
  trials: [ { batch: { benchmark: string; start: number; count: number; maxCostMicros: number } }, { benchmark: string; items: { slot: number; project: string; state: string }[] } ];
  design: [ { intent: Goal }, { version: VersionInfo; evaluation: ReportInfo; study: Study } ];
  draft: [ { plan: PlanInput; parent?: string }, Version ];
  evaluate: [ { version: string; options: EvalOptions }, Report ];
  review: [ { version: string; decision: "publish" | "retire" | "test"; testing?: import("@/domain/cloud/testing").TestRequest; report?: string }, VersionInfo ];
  decisionDraft: [ { benchmark: string }, { version: VersionInfo; evaluation: ReportInfo } ];
  voteDraft: [ { benchmark: string }, { version: VersionInfo; evaluation: ReportInfo } ];
  reprioritize: [ { version: string; snapshot: string }, { version: VersionInfo; evaluation: ReportInfo } ];
  refine: [ { report: string; stress?: import("@/domain/cloud/stress/assess").Claim }, { version: VersionInfo; evaluation: ReportInfo } ];
  launch: [ { version: string; input: string }, ProjectInfo ];
  command: [ { project: string; command: Command }, Awaited<ReturnType<ReturnType<typeof projects>["execute"]>> ];
};
type Action = keyof Operations;
export type RequestBody = { [K in Action]: { action: K; key?: string } & Operations[K][0] }[Action];

export type Transport = {
  guest: boolean;
  sampleInvoices?: string;
  examplePlants?:()=>Promise<string>;
  exampleDelivery?:()=>Promise<string>;
  setExampleInstallation?:(installed:boolean)=>Promise<void>;
  setExampleTools?:(tools:{name:string;available:boolean}[])=>Promise<void>;
  exampleStress?:()=>Promise<string>;
  sampleTurn?:(project:string,task:string)=>Promise<void>;
  exampleNetwork?:()=>Promise<string>;
  exampleTrace?:()=>Promise<{focus:string;target:string;project:string}>;
  exampleDispatch?:()=>Promise<string>;
  dispatchInput?:(id:string)=>string|undefined;
  compareDispatch?:(id:string)=>Promise<string>;
  exampleShadow?: (version: string) => Promise<void>;
  sampleReplay?: string;
  exampleReplay?: () => Promise<string>;
  exampleBenchmark?: (mode?: "votes" | "threshold" | "agreement") => Promise<string>;
  route: string;
  params: URLSearchParams;
  go: (href: string) => void;
  actor: string;
  read: (url: string) => Promise<unknown>;
  write: (request: RequestBody) => Promise<unknown>;
};
export const CloudContext = createContext<Transport | null>(null);
export function useCloud() {
  const transport = useContext(CloudContext);
  if (!transport) throw new Error("Missing workspace transport");
  return transport;
}
export function LiveCloud({ children }: { children: ReactNode }) {
  const router = useRouter();
  const params = useSearchParams();
  const pathname = usePathname();
  const { actorId } = useShell();
  return <CloudContext.Provider value={{
    guest: false, route: pathname, params, go: (href) => router.push(href), actor: actorId, read: fetcher,
    async write(request) {
      const response = await callApi<unknown>("/api/cloud", { method: "POST", body: request });
      if (!response.ok) throw new Error(response.message);
      return response.data;
    }
  }}>{children}</CloudContext.Provider>;
}

export function CloudLink({ href, children, ...props }: ComponentProps<"a"> & { href: string }) {
  const { guest } = useCloud();
  return guest ? <a href={"#" + href} {...props}>{children}</a> : <Link href={href} prefetch={false} {...props}>{children}</Link>;
}

type Answers = { usages: import("@/domain/cloud/mounts").UsagePage; shadow: import("@/domain/cloud/shadow").Shadow; learning: Learning; benchmark: BenchmarkResult; benchmarks: BenchmarkInfo[]; evidence: Evidence; version: Version; report: Report; project: ProjectDetail; overview: Overview };
export function useRecord<K extends keyof Answers>(kind: K, id = "") {
  const { guest, read } = useCloud();
  const url = kind === "overview" ? "/api/cloud" : kind === "benchmarks" ? "/api/cloud?benchmarks" : id ? "/api/cloud?" + kind + "=" + encodeURIComponent(id) : null;
  const key = guest && url ? "guest:" + url : url;
  return useSWR<Answers[K]>(key, () => read(url!) as Promise<Answers[K]>, { shouldRetryOnError: false, revalidateOnFocus: !guest });
}

export function useAction() {
  const { write, guest } = useCloud();
  const { mutate } = useSWRConfig();
  const [busy, setBusy] = useState<Action>();
  const [error, setError] = useState("");
  const active = useRef(false);
  const last = useRef<{ body: string; key: string } | null>(null);
  async function submit<K extends Action>(action: K, fields: Operations[K][0]): Promise<Operations[K][1] | undefined> {
    if (active.current) return;
    active.current = true;
    setBusy(action);
    setError("");
    try {
      let key: string | undefined;
      if (action === "register" || action === "command" || action === "launch") {
        const body = JSON.stringify([action, fields]);
        if (last.current?.body !== body) last.current = { body, key: crypto.randomUUID() };
        key = last.current.key;
      }
      const data = await write({ action, ...fields, ...(key ? { key } : {}) } as RequestBody);
      last.current = null;
      chime(Saved);
      // Never turn a completed mutation into a failed mutation if a following refresh fails.
      void mutate((key) => guest ? typeof key === "string" && key.startsWith("guest:/api/cloud") : isCloudKey(key)).catch(() => undefined);
      return data as Operations[K][1];
    } catch (e) {
      setError(e instanceof Error ? e.message : "This action could not be completed. Try again.");
    } finally {
      active.current = false;
      setBusy(undefined);
    }
  }
  return { submit, busy, error, clear: () => setError("") };
}
