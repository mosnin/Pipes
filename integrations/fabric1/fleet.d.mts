import type { Assignment, AssignmentBook } from "./assignment.mjs";

export type Job = { id: string; zone: string; mode: Assignment["mode"]; skills: string[] };
export type FleetLimits = { roles: number; perRole: number; reads: number; bytes: number };
export type FleetRequest = {
  format: "fabric1.fleet.v1"; priority: "access" | "bytes";
  jobs: Job[]; apart: [string,string][]; limits: FleetLimits;
};
export type FleetInvalid = { status: "invalid"; reason: string; job?: string };
type FleetRecord = { format: "fabric1.fleet-plan.v1"; source: FleetRequest; external_action_authorized: false };
export type Row = { roles: number; extra: number; bytes: number; peak: number };
export type FleetRole = { zone: string; jobs: {id:string; added:string[]}[]; assignment: Assignment };
export type Totals = FleetRecord & {
  minimum: number; individualBytes: number; components: number[]; classes: number[]; options: Row[];
  examined: number; feasible: number;
};
export type Ready = Totals & { status: "ready"; selected: Row; roles: FleetRole[] };
export type FleetResult = Ready | FleetInvalid |
  FleetRecord & { status: "bounded"; reason: "component"; component: string[]; classes: number; limit: number } |
  FleetRecord & { status: "blocked"; reason: "bytes"; obstruction: string[]; needed: number } |
  Totals & { status: "blocked"; reason: "roles"; obstruction: string[] };
export const fleetLimits: Readonly<{ jobs: number; states: number; perRole: number; reads: number; bytes: number }>;
export function planFleet(book: AssignmentBook, source: unknown): FleetResult;
export function readFleet(book: AssignmentBook, input: unknown): FleetRequest | FleetInvalid;
export function examineRole(book: AssignmentBook, source: unknown, ids: string[]): FleetRole | { reason: string; needed?: number };
export function checkFleet(book: AssignmentBook, saved: unknown, request?: unknown): Ready | undefined;
