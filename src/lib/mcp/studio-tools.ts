import {inspectWatch} from "@/domain/studio/watch/agent";
import {inspectInterfaces} from "@/domain/studio/interfaces/agent";
import {propose as copyProtocol} from "@/domain/studio/interfaces/copy";
import {proposal as interfaceProposal} from "@/domain/studio/interfaces/record";
import {inspectSwitching} from "@/domain/studio/switching/agent";
import {propose as saveSwitching,proposal as switchingProposal} from "@/domain/studio/switching/record";
import {inspectStability} from "@/domain/studio/stability/agent";
import {propose as saveStability,proposal as stabilityProposal} from "@/domain/studio/stability/record";
import { inspectRecourse } from "@/domain/studio/recourse/agent";
import { propose as saveRecourse, proposal as recourseProposal } from "@/domain/studio/recourse/record";
import { inspectJoint } from "@/domain/studio/joint/agent";
import { propose as saveJoint, proposal as jointProposal } from "@/domain/studio/joint/record";
import {inspectAdaptive} from "@/domain/studio/adaptive/agent";
import {propose as saveDesign,proposedDesign} from "@/domain/studio/adaptive/record";
import {inspectLimits} from "@/domain/studio/invariance/agent";
import {proposed,proposal} from "@/domain/studio/invariance/record";
import { inspectSizing, regionRequest } from "@/domain/studio/sizing/agent";
import { inspectSweep, querySchema } from "@/domain/studio/sweep/agent";
import { taskSchema } from "@/domain/studio/sweep/types";
import { sweepService } from "@/domain/studio/sweep/service";
import { effects } from "@/domain/studio/architecture/effects";
import { architecturePlan } from "@/domain/studio/architecture/plan";
import { craneSearch } from "@/domain/studio/examples/crane-search";
import { describePlacement, sealComponent, setLibrary } from "@/domain/studio/architecture/model";
import { applyMitigations, setFaults } from "@/domain/studio/failure/editor";
import { commissioning } from "@/domain/studio/decision/bench";
import { decision, analyzeDecision, fromFit } from "@/domain/studio/decision/simulate";
import { planSummary, planViews, position, readings } from "@/domain/studio/decision/review";
import { planDigest } from "@/domain/cloud/measurement-plan";
import { diagnose } from "@/domain/studio/resolution";
import { compareSignals, fitFacts } from "@/domain/studio/calibration/profile";
import { screening } from "@/domain/studio/pairs";
import { z } from "zod";
import { replayTimedCase, timingCounts } from "@/domain/studio/temporal/case";
import { inspectTiming } from "@/domain/studio/temporal/agent";
import { inspectPlacement, placementQuery } from "@/domain/studio/placement/agent";
import { authorize, catalog } from "@/domain/cloud/catalog";
import { invalid, parse } from "@/domain/cloud/plan";
import { checkTransfer } from "@/domain/cloud/shared-text";
import { createModelService } from "@/domain/dynamics/service";
import { responseSummary } from "@/domain/studio/response/agent";
import { inspectBalance } from "@/domain/studio/boundary/agent";
import { inspectStructure } from "@/domain/studio/structure/report";
import { inspectLevels } from "@/domain/studio/levels/report";
import { inspect, inspectArgs, page, simulateSummary, windowArgs } from "@/domain/studio/agent";
import { assemble, type Assembly } from "@/domain/studio/assemble";
import { applySettings, extract, isolate, nest } from "@/domain/studio/composition";
import { editDefinition, editSchema } from "@/domain/studio/editing";
import { EXAMPLES, example, blank } from "@/domain/studio/examples";
import { applySharing, applySplit, shareEdit, splitEdit } from "@/domain/studio/sharing/editing";
import { compareStorage } from "@/domain/studio/sharing/compare";
import { fromDynamics } from "@/domain/studio/exchange";
import { address, identifier, scenarioSchema, slotSchema, type Variant } from "@/domain/studio/format";
import { setScenario } from "@/domain/studio/scenario";
import { burstOrders, pressOrders, repeating } from "@/domain/studio/schedules/seed";
import { generateSchedules } from "@/domain/studio/schedules/family";
import { describeOrder, keepOrder, replayOrder } from "@/domain/studio/schedules/case";
import { schedulePlan } from "@/domain/studio/schedules/run";
import { turnInstructions } from "@/domain/cloud/turn-plan";
import { dispatchWrite, dispatchQuery, dispatchReview } from "@/domain/studio/schedules/dispatch-agent";
import { dispatch } from "@/domain/studio/schedules/dispatch";
import { dispatchBook } from "@/domain/studio/schedules/component";
import { reportingDraft, reportingWrite } from "@/domain/studio/schedules/reporting/draft";
import { reportingStudy } from "@/domain/studio/schedules/reporting/study";
import { nestedPolicy } from "@/domain/studio/schedules/nested";
import { explore, propose } from "@/domain/studio/states";
import { trackCycle, trackEvent } from "@/domain/studio/service-cycle";
import { progressDraft, proposeProgress } from "@/domain/studio/progress-review";
import { query, stateInspection } from "@/domain/studio/state-agent";
import { releaseId, studyInfo, type StudyRecord } from "@/domain/studio/release";
import { asRequestError, studioId, studioService, studyId } from "@/domain/studio/service";
import { materialize, resiliencePlan, requested, studySchema } from "@/domain/studio/study";
import { engineFor, experimentId } from "@/domain/studio/ledger";
import { regressionScreen, screenRequest } from "@/domain/studio/resilience/screen";
import { planRepairs } from "@/domain/studio/repairs/agent";
import { checkTransition } from "@/domain/studio/transitions/agent";
import { explainChange } from "@/domain/studio/contributions/agent";
import { screenProof } from "@/domain/studio/resilience/proof";
import { supplyPlan } from "@/domain/studio/resilience/seed";
import type { McpTool, ToolContext } from "./tools";

const source = z.union([z.string().min(1).max(128), z.record(z.string(), z.unknown())])
  .describe("Saved fs_ ID, example ID, sdm_ model or inline fabric1.system.v1 book.");
const offset = windowArgs.offset, limit = windowArgs.limit;
const settings = z.record(address, z.number());
const path = z.string().max(2200);
const changes = z.strictObject({
  interfaces:interfaceProposal.optional(),
  switching:switchingProposal.optional(),stability:stabilityProposal.optional(),recourse:recourseProposal.optional(),joint:jointProposal.optional(),operating:proposal.optional(),adaptive:proposedDesign.optional(),
  sharing:shareEdit.optional(),separate:splitEdit.optional(),
  progress:z.strictObject({rule:query.rule,cycle:query.cycle,required:query.required,counter:query.counter,preference:query.preference,exercise:query.exercise})
    .refine(p=>!!p.rule!==!!p.cycle,"Select one rule or one service cycle.").optional(),
  family:z.strictObject({
    variants:z.array(z.strictObject({id:identifier,cost:z.number().int().min(0).max(1_000_000_000),
      source:source.optional(),path:address.optional()})).max(16),
    slots:z.array(slotSchema).max(32)
  }).nullable().optional(),
  path: path.default(""), local: z.boolean().default(false),
  faults:z.record(z.string(),z.unknown()).nullable().optional(),
  mitigate:z.array(z.string().min(1).max(2200)).min(1).max(32).optional(),
  scenario:scenarioSchema.optional(), removeScenario:identifier.optional(),
  timing:z.strictObject({start:z.number().optional(),stop:z.number().optional(),dt:z.number().positive().optional(),
    method:z.enum(["euler","rk4"]).optional(),seed:z.number().int().nonnegative().optional(),sampledForcing:z.boolean().optional()}).optional(),
  insert: z.strictObject({ source, id: identifier.optional(), replace: identifier.optional() }).optional(),
  edits: z.array(editSchema).min(1).max(256).optional(), settings: settings.optional(), interlock:z.boolean().optional(), extract: z.boolean().optional()
});
const diff = z.record(z.string(), z.unknown()).optional().describe("{path,local,insert:{source,id?,replace?},edits,settings,extract,interlock,progress,scenario,removeScenario,timing,faults,mitigate,family,sharing,separate,operating,adaptive,joint,recourse,stability,switching,interfaces}. See model-a-system.");

async function open(tc: ToolContext, value: z.infer<typeof source>) {
  if (typeof value !== "string") {
    checkTransfer(value);
    return assemble(value);
  }
  if (value === "blank") return assemble(blank("Untitled system"));
  if (EXAMPLES.some((x) => x.id === value)) return assemble(example(value));
  if (value.startsWith("sdm_")) {
    const model = await createModelService(tc.repositories).get(tc.ctx, value);
    return assemble(fromDynamics(model.graph, model.name, model.description));
  }
  return assemble((await studioService(tc.repositories).version(tc.ctx, value)).book);
}

async function revise(tc: ToolContext, a: Assembly, input?: unknown) {
  if (!input) return a;
  const { interfaces, switching, stability, recourse, joint, adaptive, operating, sharing, separate, path, local, insert, edits, settings, faults, mitigate, family, interlock, progress:policy, scenario, removeScenario, timing, extract: take } = parse(changes, input);
  if(interfaces){
    if(Object.keys(input).length!==1)invalid("Use the reviewed protocol copy on its own.");
    const next=await copyProtocol(a,interfaces);
    checkTransfer(next.book);
    return next;
  }
  if(switching){
    if(Object.keys(input).length!==1)invalid("Use the reviewed switching plan on its own.");
    const next=await saveSwitching(a,switching);
    checkTransfer(next.book);
    return next;
  }
  if(stability){
    if(Object.keys(input).length!==1)invalid("Use the reviewed stability setting on its own.");
    const next=await saveStability(a,stability);
    checkTransfer(next.book);
    return next;
  }
  if(recourse){
    if(Object.keys(input).length!==1)invalid("Use a signal plan on its own.");
    const next=await saveRecourse(a,recourse);
    checkTransfer(next.book);
    return next;
  }
  if(joint){
    if(Object.keys(input).length!==1)invalid("Use a joint proposal on its own.");
    const next=await saveJoint(a,joint);
    checkTransfer(next.book);
    return next;
  }
  if(adaptive){
    if(Object.keys(input).length!==1)invalid("Use a measurement plan on its own.");
    const next=await saveDesign(a,adaptive);
    checkTransfer(next.book);
    return next;
  }
  if(operating){
    if(Object.keys(input).length!==1)invalid("Use an operating proposal on its own.");
    const next=await proposed(a,operating);
    checkTransfer(next.book);
    return next;
  }
  if (sharing||separate) {
    if (Object.keys(input).length!==1) invalid("Use sharing or separate as the only patch.");
    const updated=sharing?applySharing(a,sharing):await applySplit(a,separate);
    checkTransfer(updated.book);
    return updated;
  }
  if (policy) {
    if (Object.keys(input).length!==1) invalid("Use a progress proposal as the only patch.");
    const target=policy.cycle ? trackCycle(a,policy.cycle) : {a,id:policy.rule!};
    const inputModel=policy.counter ? trackEvent(target.a,policy.counter) : target.a;
    const {review,contract}=proposeProgress(inputModel,explore(inputModel),target.id,policy.preference,
      policy.cycle || policy.counter ? a : undefined,policy.required);
    const book=progressDraft(review,policy.exercise,contract);
    checkTransfer(book);
    return assemble(book);
  }
  if (removeScenario) {
    if (!a.book.scenarios?.some((s) => s.id===removeScenario)) invalid("Unknown scenario.");
    const next = a.book.scenarios!.filter((s) => s.id!==removeScenario);
    a = assemble({ ...a.book,scenarios:next.length ? next : undefined });
  }
  if (family!==undefined) {
    const variants:Variant[]=[];
    for(const {id,cost,source,path:from} of family?.variants??[]) {
      const prior=a.book.family?.variants.find(item=>item.id===id);
      if(source===undefined && !from && !prior) invalid("Supply a source or a mounted path for "+id+".");
      const origin=source===undefined ? a : await open(tc,source);
      const model=from ? extract(origin,from) : source===undefined ? prior!.model : origin.book;
      variants.push({id,cost,model:sealComponent(model)});
    }
    a=assemble(setLibrary(a,family===null?null:{variants,slots:family.slots}));
  }
  if (local) a = assemble(isolate(a, path));
  if (insert) {
    const sub = await open(tc, insert.source);
    a = assemble(nest(a, path, sub.book, insert.id, insert.replace).book);
  }
  if (edits) a = assemble(editDefinition(a, path, edits));
  if (settings) a = assemble(applySettings(a, settings));
  if (faults!==undefined) a=assemble(setFaults(a,path,faults));
  if (mitigate) a=assemble(applyMitigations(a,path,mitigate));
  if (take) a = assemble(extract(a, path));
  if (scenario || timing) {
    const book=scenario ? setScenario(a,scenario) : a.book;
    const {method=book.method,seed=book.seed,sampledForcing=book.sampledForcing,...time}=timing ?? {};
    a=assemble({...book,method,seed,...(sampledForcing!==undefined ? {sampledForcing}:{}),time:{...book.time,...time}});
  }
  if (interlock) {
    const { book, plan, next } = propose(a, explore(a));
    if (!book || !next) invalid(plan.reason || "No new interlock to apply.");
    if (!next.ok) invalid("Some rules remain unresolved after the proposed interlock. Inspect the trace and submit an explicit design.");
    a = assemble(book);
  }
  checkTransfer(a.book);
  return a;
}

function tool<T extends z.ZodRawShape>(name: string, title: string, description: string, write: boolean,
  shape: T, run: (input: z.infer<z.ZodObject<T>>, tc: ToolContext) => Promise<unknown>): McpTool {
  const schema = z.strictObject(shape);
  const { properties, required } = z.toJSONSchema(schema, { io: "input", target: "draft-7" });
  const capability = write ? "systems:design" : "systems:read";
  return {
    name, title, description, capability, effect: write ? "write" : "read",
    inputSchema: { type: "object", properties: properties ?? {}, required: required ?? [], additionalProperties: false },
    annotations: write ? { idempotentHint: true } : { readOnlyHint: true },
    async handler(args, tc) {
      authorize(tc.ctx, write ? "workflows.edit" : "workflows.view", capability);
      try { return await run(parse(schema, args), tc); }
      catch (error) { return asRequestError(error); }
    }
  };
}

async function resolveStudy(a:Assembly, release:string, spec:Record<string,unknown>, read:(id:string)=>Promise<StudyRecord>) {
  if (Object.hasOwn(spec,"screen")) {
    if(Object.keys(spec).length!==1) return invalid("Use screen alone with a prior study ID.");
    const source=await read(parse(studyId,spec.screen));
    if(source.release!==release) return invalid("Use the same saved version as the source study.");
    return screenRequest(source.study);
  }
  if (!Object.hasOwn(spec,"preset")) return spec;
  if(spec.preset==="regions")return regionRequest(release,spec);
  if(spec.preset==="crane"){
    if(Object.keys(spec).length!==1 || release!==await releaseId(assemble(example("crane")).book))
      return invalid("Use crane alone on the unmodified overhead crane.");
    return craneSearch;
  }
  if(spec.preset==="press") {
    if(Object.keys(spec).length!==1 || release!==await releaseId(assemble(example("shifts")).book))
      return invalid("Use press alone on the unmodified production example.");
    return {schedules:pressOrders(),finer:true};
  }
  if(spec.preset==="orders") {
    if(release!==await releaseId(assemble(example("bursts")).book)) return invalid("Use orders on the original peak fleet.");
    const {prefix}=parse(z.strictObject({preset:z.literal("orders"),prefix:z.array(z.number().int().min(0).max(1)).max(6).default([])}),spec);
    return {schedules:{...burstOrders(),prefix},finer:!!prefix.length};
  }
  if (Object.keys(spec).length!==1 || spec.preset!=="supply" || release!==await releaseId(assemble(example("supply")).book))
    return invalid("Use the supply preset alone on the unmodified replenishment network.");
  return supplyPlan(a);
}

export const STUDIO_TOOLS: McpTool[] = [
  tool("inspect_assembly", "Inspect a nested system", "Omit source for library. Page one path. Use contracts for timing, impact for target routes.", false,
    { source: source.optional(), ...inspectArgs.shape },
    async ({ source, ...options }, tc) => {
      if(options.view==="structure"){
        if(!source||[options.risk,options.levels,options.placement,options.target,options.reverse,options.shared].some(v=>v!==undefined))
          return invalid("Supply a source and structure options only.");
        if(options.structure&&Object.hasOwn(options.structure,"choice")){
          if(Object.keys(options.structure).length!==1||options.path!==undefined)
            return invalid("Inspect one operating policy at a time.");
          const {inspectChoice}=await import("@/domain/studio/choice/agent");
          return inspectChoice(await open(tc,source),options.structure.choice,options.offset,options.limit);
        }
        if(options.structure&&Object.hasOwn(options.structure,"continuous")){
          if(Object.keys(options.structure).length!==1||options.path!==undefined)
            return invalid("Inspect one continuous study at a time.");
          const {inspectContinuous}=await import("@/domain/studio/continuous/agent");
          return inspectContinuous(await open(tc,source),options.structure.continuous,options.offset,options.limit);
        }
        if (options.structure && Object.hasOwn(options.structure, "tuning")) {
          if(Object.keys(options.structure).length!==1||options.path!==undefined)
            return invalid("Use one tuning request with all settings and cases.");
          const {inspectTuning}=await import("@/domain/studio/tuning/agent");
          return inspectTuning(await open(tc,source),options.structure.tuning,options.offset,options.limit);
        }
        if (options.structure && Object.hasOwn(options.structure, "sensitivity")) {
          if(Object.keys(options.structure).length!==1||options.path!==undefined)
            return invalid("Use the measurement and setting inside the sensitivity request.");
          const {inspectSensitivity}=await import("@/domain/studio/adjoint/agent");
          return inspectSensitivity(await open(tc,source),options.structure.sensitivity,options.offset,options.limit);
        }
        if (options.structure && Object.hasOwn(options.structure, "clock")) {
          if (Object.keys(options.structure).length !== 1 || options.path !== undefined)
            return invalid("Review one clock request. Put the installation path inside request.");
          const { inspectClock } = await import("@/domain/studio/clock/agent");
          return inspectClock(await open(tc, source), options.structure.clock, id => open(tc, id), options.offset, options.limit);
        }
        if(options.structure&&Object.hasOwn(options.structure,"reservation")){
          if(Object.keys(options.structure).length!==1||options.path!==undefined)
            return invalid("Inspect one installed resource per request.");
          const {inspectReservation}=await import("@/domain/studio/reservation/agent");
          return inspectReservation(await open(tc,source),options.structure.reservation,options.offset,options.limit);
        }
        if(options.structure&&Object.hasOwn(options.structure,"allowance")){
          if(Object.keys(options.structure).length!==1||options.path!==undefined)
            return invalid("Choose the resource and installation inside the allowance request.");
          const {inspect}=await import("@/domain/studio/allowance/agent");
          return inspect(await open(tc,source),options.structure.allowance,options.offset,options.limit);
        }
        if(options.structure&&Object.hasOwn(options.structure,"scale")){
          if(Object.keys(options.structure).length!==1||options.path!==undefined)
            return invalid("Inspect joint capacity for one whole system.");
          if(typeof source==="string"&&EXAMPLES.some(e=>e.id===source)){
            const {inspectExample}=await import("./example-cases");
            return inspectExample(source,options.structure.scale,options.offset,options.limit);
          }
          const {inspect}=await import("@/domain/studio/scale/agent");
          return inspect(await open(tc,source),options.structure.scale,options.offset,options.limit);
        }
        if(options.structure&&Object.hasOwn(options.structure,"modes")){
          if(Object.keys(options.structure).length!==1||options.path!==undefined)
            return invalid("Inspect installed modes for one whole system.");
          const {inspect}=await import("@/domain/studio/modes/agent");
          return inspect(await open(tc,source),options.structure.modes,options.offset,options.limit);
        }
        if(options.structure&&Object.hasOwn(options.structure,"wiring")){
          if(Object.keys(options.structure).length!==1||options.path!==undefined)
            return invalid("Check one wiring study and choose the scope inside the request.");
          const {inspect}=await import("@/domain/studio/wiring/agent");
          return inspect(await open(tc,source),options.structure.wiring,options.offset,options.limit);
        }
        if(options.structure&&Object.hasOwn(options.structure,"histories")){
          if(Object.keys(options.structure).length!==1||options.path!==undefined)
            return invalid("Check load histories on one complete assembly.");
          const {inspect}=await import("@/domain/studio/reach/agent");
          return inspect(await open(tc,source),options.structure.histories,options.offset,options.limit);
        }
        if(options.structure&&Object.hasOwn(options.structure,"propagation")){
          if(Object.keys(options.structure).length!==1||options.path!==undefined)
            return invalid("Check propagation on one complete assembly.");
          const {inspectPropagation}=await import("@/domain/studio/propagation/agent");
          return inspectPropagation(await open(tc,source),options.structure.propagation,options.offset,options.limit);
        }
        if(options.structure&&Object.hasOwn(options.structure,"portContracts")){
          if(Object.keys(options.structure).length!==1||options.path!==undefined)
            return invalid("Check port contracts on one complete assembly.");
          const {inspectContracts}=await import("@/domain/studio/contracts/agent");
          return inspectContracts(await open(tc,source),options.structure.portContracts,options.offset,options.limit);
        }
        if(options.structure&&Object.hasOwn(options.structure,"merge")){
          if(Object.keys(options.structure).length!==1||options.path!==undefined)
            return invalid("Compare whole versions without another structural query.");
          const {inspectMerge}=await import("@/domain/studio/merge/agent");
          return inspectMerge(await open(tc,source),options.structure.merge,s=>open(tc,s),options.offset,options.limit);
        }
        return inspectStructure(await open(tc,source),options.path??"",options.structure??{},options.offset,options.limit);
      }
      if(options.structure) return invalid("Use view structure for a hierarchy.");
      if(options.view==="levels"){
        if(!source||[options.risk,options.placement,options.target,options.reverse,options.shared].some(v=>v!==undefined))
          return invalid("Supply a source and map options only.");
        return inspectLevels(await open(tc,source),options.path??"",options.levels??{},options.offset,options.limit);
      }
      if(options.levels) return invalid("Use view levels for map inputs.");
      if (options.view === "placement") {
        if ([options.risk, options.path, options.target, options.reverse, options.shared].some((v) => v !== undefined))
          invalid("Use placement on the whole assembly.");
        const q = parse(placementQuery, options.placement ?? {});
        if (q.system) {
          if (source || q.spec) invalid("Use a placement review version on its own.");
          const v = await catalog({ repos: tc.repositories, runs: tc.workflow.runs, now: Date.now }).version(tc.ctx, q.system);
          if (!v.placement) return invalid("Choose a placement review system.");
          if (q.expected && q.expected !== v.placement.expected) invalid("The review IDs differ.");
          return inspectPlacement(await open(tc, v.placement.source),
            { ...q, spec: v.placement.spec, expected: v.placement.expected }, options.offset, options.limit);
        }
        if (!source) return invalid("Supply a model source or a placement review system.");
        return inspectPlacement(await open(tc, source), q, options.offset, options.limit);
      }
      if (options.placement) invalid("Use view placement for placement inputs.");
      if (!source) return {
        examples: ["blank", ...EXAMPLES.map((v) => v.id)],
        ...page((await studioService(tc.repositories).list(tc.ctx)).map((e) => ({ id: e.id, name: e.name, systems: e.systems, unit: e.unit })), options.offset, options.limit)
      };
      return inspect(await open(tc, source), options);
    }),
  tool("save_assembly", "Save a system version", "Save one patch, extract a component or send patch.merge (merge-systems). Draft only.", true,
    { source, patch: diff },
    async ({ source, patch }, tc) => {
      if(patch&&Object.hasOwn(patch,"merge")){
        if(Object.keys(patch).length!==1)return invalid("Save a reviewed merge without another patch.");
        const {saveMerge}=await import("@/domain/studio/merge/contract");
        const approved=parse(saveMerge.omit({base:true}),patch.merge);
        return studioService(tc.repositories).merge(tc.ctx,{base:source,...approved});
      }
      if(patch&&Object.hasOwn(patch,"tuning")){
        if(Object.keys(patch).length!==1)return invalid("Save only the reviewed tuning change.");
        const {saveTuning}=await import("@/domain/studio/tuning/agent");
        const book=await saveTuning(await open(tc,source),patch.tuning);
        const parent=typeof source==="string"&&studioId.safeParse(source).success?source:undefined;
        return studioService(tc.repositories).save(tc.ctx,book,parent);
      }
      if(patch&&Object.hasOwn(patch,"sensitivity")){
        if(Object.keys(patch).length!==1)return invalid("Save only the reviewed sensitivity change.");
        const {saveSensitivity}=await import("@/domain/studio/adjoint/agent");
        const book=await saveSensitivity(await open(tc,source),patch.sensitivity);
        const parent=typeof source==="string"&&studioId.safeParse(source).success?source:undefined;
        return studioService(tc.repositories).save(tc.ctx,book,parent);
      }
      if (patch && Object.hasOwn(patch, "clock")) {
        if (Object.keys(patch).length !== 1) return invalid("Save the clock review as a separate draft.");
        const { saveClock } = await import("@/domain/studio/clock/agent");
        const book = await saveClock(await open(tc, source), patch.clock, id => open(tc, id));
        const parent = typeof source === "string" && studioId.safeParse(source).success ? source : undefined;
        return studioService(tc.repositories).save(tc.ctx, book, parent);
      }
      if(patch&&Object.hasOwn(patch,"scale")){
        if(Object.keys(patch).length!==1)return invalid("Save only the reviewed capacity proposal.");
        const {save}=await import("@/domain/studio/scale/agent");
        const book=await save(await open(tc,source),patch.scale);
        const parent=typeof source==="string"&&studioId.safeParse(source).success?source:undefined;
        return studioService(tc.repositories).save(tc.ctx,book,parent);
      }
      if(patch&&Object.hasOwn(patch,"modes")){
        if(Object.keys(patch).length!==1)return invalid("Save only the reviewed mode declaration.");
        const {save}=await import("@/domain/studio/modes/receipt");
        const book=await save(await open(tc,source),patch.modes);
        const parent=typeof source==="string"&&studioId.safeParse(source).success?source:undefined;
        return studioService(tc.repositories).save(tc.ctx,book,parent);
      }
      if(patch&&Object.hasOwn(patch,"wiring")){
        if(Object.keys(patch).length!==1)return invalid("Save the checked wiring without another patch.");
        const {save}=await import("@/domain/studio/wiring/record");
        const book=await save(await open(tc,source),patch.wiring);
        const parent=typeof source==="string"&&studioId.safeParse(source).success?source:undefined;
        return studioService(tc.repositories).save(tc.ctx,book,parent);
      }
      if(patch&&Object.hasOwn(patch,"loadHistory")){
        if(Object.keys(patch).length!==1)return invalid("Save the checked setting without another patch.");
        const {save}=await import("@/domain/studio/reach/record");
        const next=await save(await open(tc,source),patch.loadHistory);
        const parent=typeof source==="string"&&studioId.safeParse(source).success?source:undefined;
        return studioService(tc.repositories).save(tc.ctx,next.book,parent);
      }
      if(patch&&Object.hasOwn(patch,"propagation")){
        if(Object.keys(patch).length!==1)return invalid("Save propagation settings without another patch.");
        const {proposal}=await import("@/domain/studio/propagation/record");
        const next=await proposal(await open(tc,source),patch.propagation);
        const parent=typeof source==="string"&&studioId.safeParse(source).success?source:undefined;
        return studioService(tc.repositories).save(tc.ctx,next.book,parent);
      }
      if(patch&&Object.hasOwn(patch,"portContract")){
        if(Object.keys(patch).length!==1)return invalid("Save checked port contracts without another patch.");
        const {recordedContract}=await import("@/domain/studio/contracts/agent");
        const next=await recordedContract(await open(tc,source),patch.portContract);
        const parent=typeof source==="string"&&studioId.safeParse(source).success?source:undefined;
        return studioService(tc.repositories).save(tc.ctx,next.book,parent);
      }
      const a = await revise(tc, await open(tc, source), patch);
      const parent = typeof source === "string" && studioId.safeParse(source).success ? source : undefined;
      return studioService(tc.repositories).save(tc.ctx, a.book, parent);
    }),
  tool("plan_repairs", "Plan shared repairs", "Compare priorities and outage exposure. See plan-repairs.", false,
    { source,query:z.record(z.string(),z.unknown()).describe("{show,path?,preset|spec,step?,counts?,rule?,expected?}"),offset,limit },
    async ({source,query,offset,limit},tc)=>planRepairs(await open(tc,source),query,offset,limit)),
  tool("check_transition", "Check a parallel changeover", "Plan and replay bounded changes. See rehearse-a-transition.", false,
    { source,query:z.record(z.string(),z.unknown()).describe("{show,preset|spec,rule?,expected?,at?,round?,paths?,journal?,timing?}"),offset,limit },
    async ({source,query,offset,limit},tc)=>checkTransition(await open(tc,source),query,offset,limit)),
  tool("explain_change", "Trace a change through a system", "Measure setting and subsystem contributions. See explain-system-changes.", false,
    { source, query:z.record(z.string(),z.unknown()).describe("{show,spec|preset,path?,at?,expected?}"), offset, limit },
    async ({source,query,offset,limit},tc) => explainChange(await open(tc,source),query,offset,limit)),
  tool("simulate_assembly", "Simulate a nested system", "Simulate a patch. Pick one path, exercise for events, balance:{} for stocks, timing:{} for deadlines or response:{} for shocks.", false,
    { source, patch: diff, settings: settings.optional(), path: path.optional(), exercise:identifier.optional(),events:z.boolean().optional(),
      samples: z.number().int().min(2).max(256).optional(), loop: z.boolean().optional(), offset, limit,
      watch:z.record(z.string(),z.unknown()).optional().describe("{show,plan,expected}. See choose-readings."),
      interfaces:z.record(z.string(),z.unknown()).optional().describe("{show,plan,other,expected}. See compare-interfaces."),
      switching:z.record(z.string(),z.unknown()).optional().describe("{show,plan,scope,expected}, {compare} or {diagnose}. See verify-handoffs, compare-responses and choose-experiments."),
      stability:z.record(z.string(),z.unknown()).optional().describe("{show,plan,expected}. See check-stability."),
      recourse:z.record(z.string(),z.unknown()).optional().describe("{show,plan,inspect,expected}. See share-signals."),
      joint:z.record(z.string(),z.unknown()).optional().describe("{show,design,pins,expected}. See coordinate-controls."),
      adaptive:z.record(z.string(),z.unknown()).optional().describe("{show,design,expected}. See design-a-measurement-policy."),
      operating:z.record(z.string(),z.unknown()).optional().describe("{show,row,value,compare,expected,spec}. See check-operating-limits."),
      sharing:z.record(z.string(),z.unknown()).optional().describe("{stock,reading?,from?,limit?,finer?,locations?,expected?}. See compose-shared-storage."),
      balance: z.record(z.string(),z.unknown()).optional().describe("{view,stock,also,first,last,expected,origin?}. See reconcile-a-system or bound-material-origin."),
      timing: z.record(z.string(),z.unknown()).optional().describe("{view,contract?,row?,through?,expected?}. See check-timing."),
      response: z.record(z.string(), z.unknown()).optional().describe("Optional {view,spec,expected,sign,index}. See measure-transients.") },
    async ({ source, patch, response, timing, balance, sharing, operating, adaptive, joint, recourse, stability, switching, interfaces, watch, ...params }, tc) => {
      const a = await revise(tc, await open(tc, source), patch);
      if(watch){
        if([patch,interfaces,switching,stability,recourse,joint,adaptive,operating,sharing,timing,balance,response,params.events,params.loop,params.samples,params.path,params.settings,params.exercise].some(x=>x!==undefined))
          invalid("Use watch on the reviewed source without another simulation or patch.");
        return inspectWatch(a,watch,params.offset,params.limit);
      }
      if(interfaces){
        if([switching,stability,recourse,joint,adaptive,operating,sharing,timing,balance,response,params.events,params.loop,params.samples,params.path,params.settings,params.exercise].some(x=>x!==undefined))
          invalid("Use interfaces separately from other simulations.");
        return inspectInterfaces(a,interfaces,(id)=>open(tc,id),params.offset,params.limit);
      }
      if(switching){
        if([stability,recourse,joint,adaptive,operating,sharing,timing,balance,response,params.events,params.loop,params.samples,params.path,params.settings,params.exercise].some(x=>x!==undefined))
          invalid("Use switching separately from other simulations.");
        return inspectSwitching(a,switching,params.offset,params.limit);
      }
      if(stability){
        if([recourse,joint,adaptive,operating,sharing,timing,balance,response,params.events,params.loop,params.samples,params.path,params.settings,params.exercise].some(x=>x!==undefined))
          invalid("Use stability separately from other simulations.");
        return inspectStability(a,stability,params.offset,params.limit);
      }
      if(recourse){
        if([joint,adaptive,operating,sharing,timing,balance,response,params.events,params.loop,params.samples,params.path,params.settings,params.exercise].some(x=>x!==undefined))
          invalid("Use recourse separately from the other simulations.");
        return inspectRecourse(a,recourse,params.offset,params.limit);
      }
      if(joint){
        if([adaptive,operating,sharing,timing,balance,response,params.events,params.loop,params.samples,params.path,params.settings,params.exercise].some(x=>x!==undefined))
          invalid("Use joint separately from the other simulations.");
        return inspectJoint(a,joint,params.offset,params.limit);
      }
      if(adaptive){
        if([operating,sharing,timing,balance,response,params.events,params.loop,params.samples,params.path,params.settings,params.exercise].some(x=>x!==undefined))
          invalid("Use adaptive separately from the other simulations.");
        return inspectAdaptive(a,adaptive,params.offset,params.limit);
      }
      if(operating){
        if([sharing,timing,balance,response,params.events,params.loop,params.samples,params.path,params.settings,params.exercise].some(x=>x!==undefined))
          invalid("Use operating separately from the other simulations.");
        return inspectLimits(a,operating,params.offset,params.limit);
      }
      if(sharing){
        if([timing,balance,response,params.events,params.loop,params.samples,params.path,params.settings,params.offset,params.limit].some(x=>x!==undefined))
          invalid("Use sharing by itself. Put settings in patch and page with sharing.from and sharing.limit.");
        return compareStorage(a,sharing,params.exercise);
      }
      if (balance) {
        if ([timing,response,params.events,params.loop,params.samples].some(x=>x!==undefined))
          invalid("Use balance separately from timing, series, events, loops or shock response.");
        return inspectBalance(a,{balance,...params});
      }
      if (timing) {
        if ([response,params.events,params.path,params.loop,params.samples].some((x)=>x!==undefined))
          invalid("Use timing separately from series, events, loops or shock response.");
        return inspectTiming(a,{timing,...params});
      }
      return response ? responseSummary(a, {...params, response}) : simulateSummary(a, params);
    }),
  tool("plan_measurements","Choose the next measurement","Find a common action or a test under a worst-case budget. Pass [test,value] readings. Omit spec for the cooling example. See plan-measurements.",false,
    { source,spec:z.record(z.string(),z.unknown()).optional(),study:z.string().max(64).optional(),
      readings:z.array(z.array(z.number()).length(2)).max(12).optional(),view:z.enum(planViews).default("next"),
      index:z.number().int().min(0).max(11).optional(),expected:z.string().max(80).optional() },
    async ({source,spec,study,readings:history,view,index,expected},tc)=>{
      const a=await open(tc,source);
      const release=await releaseId(a.book);
      if(!spec && source!=="cooling")return invalid("Provide the decision specification.");
      let input=spec??commissioning();
      if(study!==undefined){
        if(!spec || Object.hasOwn(spec,"worlds"))return invalid("Use the study instead of a model list.");
        const api=studioService(tc.repositories);
        const stored=await api.result(tc.ctx,study);
        if(stored.release!==release || !stored.study.fit)return invalid("Select a calibration of this source.");
        if((await api.replay(tc.ctx,study)).status!=="matched")return invalid("The calibration does not reproduce.");
        input={...spec,worlds:fromFit(stored.study)};
      }
      const data=analyzeDecision(decision(a,input));
      const plan=await planDigest(release,data.spec,study);
      if(expected!==undefined && expected!==plan)return invalid("The decision setup changed. Recheck the source and measurements.");
      const state=position(data,parse(readings,history??[]));
      const answer=planSummary(data,state,view,index);
      return view==="information"?answer:{plan,...answer};
    }),
  tool("check_states", "Check state machines", "Check states or interlocks. Use progress with rule or cycle and required scenarios. Use progress_memory for repeated states. See design-from-scenarios.", false,
    { source, patch:diff, ...query },
    async ({source,patch,...params},tc) => stateInspection(await revise(tc,await open(tc,source),patch),params)),
  tool("inspect_sweep","Inspect a design search","Quote release + request (preset crane/regions or study, designs, partSize, finalists). Then status by id. Page groups or frozen results. Replay a rank by condition.",false,
    querySchema.shape,(args,{ctx,repositories})=>inspectSweep(repositories,ctx,args)),
  tool("screen_sweep","Screen one group","Submit id and zero-based part. Reuse the receipt on retry. Never supplies data or selects a winner.",true,
    taskSchema.shape,(args,{ctx,repositories})=>sweepService(repositories).work(ctx,args)),
  tool("run_experiment", "Compare system designs", "Record a design study. Use axes, synthesis with optional axes, calibration, resilience or schedules. Use spec.sweep for start, pause, resume, freeze or confirm. See distribute-search.", true,
    { release: studioId, spec: z.record(z.string(), z.unknown()), expected:studyId.optional() },
    async ({ release, spec, expected }, { ctx, repositories }) => {
      const api=studioService(repositories);
      if(Object.hasOwn(spec,"sweep")){
        if(expected!==undefined||Object.keys(spec).length!==1)invalid("Pass only sweep in spec. Pin expected inside the start command.");
        return sweepService(repositories).command(ctx,release,spec.sweep);
      }
      let input:unknown=spec;
      if (Object.hasOwn(spec,"preset") || Object.hasOwn(spec,"screen")) {
        const original=await api.version(ctx,release);
        input=await resolveStudy(assemble(original.book),original.id,spec,id=>api.result(ctx,id));
      }
      const result = await api.run(ctx, release, input, expected);
      const { candidates, trials, largestDrift } = result.study;
      const selected = candidates[result.selected];
      const failures = trials.map((t, i) => t.candidate === selected.id && (!t.complete || t.pair?.ok === false) ? i : -1).filter((i) => i >= 0);
      if(result.schedules) return {...studyInfo(result),selectedRelease:result.choice,
        designs:result.study.schedules!.designs,firstRegression:result.study.schedules!.regressions[0]};
      return { ...studyInfo(result), ...(result.study.reducedTiming?.length ? {reducedTiming:result.study.reducedTiming.slice(0,4)} : {}), selectedRelease: result.choice, choice: selected, ...(result.study.fit?{fit:fitFacts(result.study.fit,selected.id)}:{}), ...(result.study.search?{search:result.study.search}:{}), comparison:result.study.comparison, verification:result.study.verification, failures: failures.slice(0, 8), totalFailed: failures.length, largestDrift };
    }),
  tool("inspect_experiment", "Inspect simulation evidence", "Omit study for recent results. Use sizing with release + spec (policy or regions preset) or a saved sizing study. Price a comparison with plan, release and spec. Use effects with candidate for matched removals. Use dispatch for turn policies or nested completion checks, schedules by order index, cases, challenges, screen, proof, candidates, frontier, fit, spec or events. Use coverage for lost triggers or timing with index for a case. Use resolution for a third step or replay to verify.", false,
    { study: studyId.optional(), release: studioId.optional(), view: z.enum(["cases", "candidates", "spec", "events", "replay", "resolution","frontier","effects","fit","plan","challenges","screen","proof","timing","coverage","schedules","dispatch","sizing"]).default("cases"),
      dispatch:z.record(z.string(),z.unknown()).optional(),
      timing:z.record(z.string(),z.unknown()).optional(),
      spec:z.record(z.string(),z.unknown()).optional(),
      index: z.number().int().nonnegative().optional(),
      candidate: z.number().int().nonnegative().optional(), phase: z.enum(["design", "validation", "finer"]).optional(), offset, limit },
    async ({ study, release, view, index, candidate, phase, offset, limit, spec:input, timing, dispatch:turns }, { ctx, repositories }) => {
      if(turns && view!=="dispatch") return invalid("Use dispatch options only in the dispatch view.");
      if(view==="dispatch" && (!study || index!==undefined || phase)) return invalid("Use a schedule study without trial or phase filters.");
      if (timing && view!=="timing") return invalid("Use a timing query in the timing view.");
      if ((view==="timing" || view==="coverage") && (!study || candidate!==undefined || phase))
        return invalid("Choose a study without candidate or phase filters.");
      const api = studioService(repositories);
      if(view==="sizing"){
        if(index!==undefined||phase||candidate!==undefined)invalid("Use sizing without trial filters.");
        return inspectSizing(api,ctx,{study,release,input,offset,limit});
      }
      if (view==="plan") {
        if (!release || !input || study || index!==undefined || phase || candidate!==undefined)
          return invalid("Use release and spec to price an experiment before running it.");
        const original=await api.version(ctx,release);
        const a=assemble(original.book);
        const spec=parse(studySchema,await resolveStudy(a,original.id,input,key=>api.result(ctx,key)));
        const plan=spec.schedules?schedulePlan(a,spec).plan:spec.synthesis?architecturePlan(a,spec):resiliencePlan(a,spec);
        const id=await experimentId(ctx.workspaceId,original.id,engineFor(spec),spec);
        return {release:original.id,expected:id,...plan};
      }
      if (input) return invalid("Use spec only with the plan view.");
      if (!study && ["challenges","screen","proof"].includes(view)) return invalid("Choose a resilience study.");
      if(view==="schedules" && (!study || phase==="design" || index===undefined && (phase || candidate!==undefined)))
        return invalid("Use a schedule study. Include an order index for a candidate or clock.");
      if (view==="replay" && !study) invalid("Choose a study for independent replay.");
      if (!study && view==="fit") invalid("Choose a calibration study.");
      if (!study && (view==="frontier"||view==="effects")) invalid("Choose an architecture study.");
      if(view==="effects"&&(index!==undefined||phase))return invalid("Use candidate with effects. This view uses only screening conditions.");
      if (!study && (view==="events" || view==="resolution")) invalid("Choose a study and a case index.");
      if(view==="cases"&&index!==undefined&&(!study||offset))return invalid("Use a study and one case index without an offset.");
      if (!study) return page(await api.history(ctx, release), offset, limit);
      const record = await api.result(ctx, study);
      if (release && (await api.version(ctx, release)).id !== record.release) invalid("Study and version do not match.");
      if(view==="replay") return api.replay(ctx,record.id);
      if(view==="dispatch"){
        const q=parse(dispatchQuery,turns??{});
        if(q.show==="project"){
          if(q.both || q.nested || q.path.length) return invalid("Use one design without a path or nested rehearsal.");
          const d=dispatch(record.study,candidate??record.selected,q);
          const original=await api.version(ctx,record.release);
          const turns=await turnInstructions(record,original,d);
          return {study,candidate:turns.candidate,control:d.control,kept:d.root.kept,orders:d.game.outcomes.length,
            paired:d.paired,overlap:d.exposure,verified:d.verified,tasks:d.game.slots+2,project:{turns}};
        }
        const book=q.nested?(await api.version(ctx,record.release)).book:undefined;
        return dispatchReview(record,q,candidate,offset,limit,book);
      }
      if(view==="schedules") {
        const data=record.study,spec=data.spec.schedules,stats=data.schedules;
        if(!spec || !stats) return invalid("Choose a schedule comparison.");
        const original=await api.version(ctx,record.release),source=assemble(original.book);
        if(index===undefined) {
          const orders=generateSchedules(source,spec).orders;
          return {study,lanes:spec.lanes,designs:stats.designs,...record.schedules,
            ...page(orders.map(o=>describeOrder(data,o)),offset,limit??4)};
        }
        const id=candidate??record.selected;
        const {order,trace,reason,result}=replayOrder(source,data,index,id,phase==="finer");
        return {study,order:describeOrder(data,order),candidate:id,finer:phase==="finer",matched:"case",
          breaches:result.readings.filter(r=>r.pass===false).slice(0,4).map(({variable,value,at,unit,min,max})=>({variable,value,at,unit,min,max})),
          firstMismatch:reason,misses:result.events?.missed,violation:result.events?.violations[0],
          ...page(trace,offset,limit??8)};
      }
      if(view==="coverage") {
        const reduced=record.study.reducedTiming ?? [];
        return {study,selected:record.selected,confirmed:record.confirmed,possiblyTruncated:reduced.length===128,
          ...page(reduced,offset,limit)};
      }
      if(view==="timing") {
        if (index===undefined) return invalid("Choose a recorded case index.");
        const original=await api.version(ctx,record.release);
        const {model,result,phase,condition,fine,candidate}=replayTimedCase(assemble(original.book),record.study,index);
        const facts=await inspectTiming(model,{timing:timing ?? {},offset,limit},result);
        return {study,index,phase,condition,fine,candidate,matched:"timing",...facts};
      }
      if (view==="resolution") {
        if(index===undefined) return invalid("Choose a case index.");
        const original=await api.version(ctx,record.release);
        return {study,index,...diagnose(assemble(original.book),record.study,index)};
      }
      const { spec, candidates, trials, largestDrift } = record.study;
      const info = studyInfo(record);
      if(view==="proof") return {study,release:record.release,lean:screenProof(record.study)};
      if(view==="screen") {
        const screen=regressionScreen(record.study);
        return {study,release:record.release,...screen,
          ...(screen.cases.length?{spec:{screen:study}}:{}),canConfirm:false};
      }
      if(view==="challenges") {
        const review=record.study.resilience;
        const config=spec.resilience;
        if (!review || !config) return invalid("Choose a resilience study.");
        if (index!==undefined) {
          const round=review.history[index]??invalid("Choose a recorded challenge index.");
          return {study,index,at:config.at,timeUnit:config.timeUnit,limit:config.limit,band:config.band,
            recoverBy:config.recoverBy,sources:config.sources,outputs:config.outputs,...round};
        }
        return {...info,initial:review.initial,worstCaseRuns:review.runs,perRound:review.perRound,
          ...page(review.history.map(({candidate,peak,estimated,counterexample,added,warnings},index)=>
            ({index,candidate,peak,estimated,counterexample,added,warnings})),offset,limit)};
      }
      if(view==="fit") {
        const fit=record.study.fit;
        if(!fit || !spec.calibration) return invalid("Choose a calibration study.");
        if(index===undefined) return {...info,...fitFacts(fit,record.selected),ranges:fit.ranges,
          ...page(fit.rows,offset,limit??4)};
        const row=trials[index];
        if(!row?.fit) return invalid("Choose a case index with a simulated trace.");
        const signals=compareSignals(spec,row);
        return {study,index,phase:row.phase,candidate:row.candidate,timeUnit:spec.calibration.timeUnit,
          channels:signals.map(({samples,...rest})=>({...rest,count:samples.length})),
          columns:["signal","time","observed","predicted","observedMinusPredicted","tolerances"],
          ...page(signals.flatMap(s=>s.samples.map(t=>[s.signal,t.time,t.observed,t.prediction,t.error,t.standard])),offset,limit??8)};
      }
      if(view==="frontier"||view==="effects") {
        const search=record.study.search;
        if(!search) return invalid("Choose an architecture study.");
        const original=await api.version(ctx,record.release);
        const family=original.book.family;
        if(!family) return invalid("The source has no design library.");
        if(view==="effects"){
          const {rows,...summary}=effects(record.study,family,candidate);
          return {study,...summary,...page(rows,offset,Math.min(4,limit??4))};
        }
        return {...info,totalDesigns:search.total,affordable:search.affordable,complete:search.complete,
          evaluated:search.evaluated,rejected:search.rejected,...page(search.frontier.map(id=>{
            const change=candidates[id].architecture!;
            return {id,cost:change.cost,risk:change.risk,instances:change.instances,method:change.method,
              ...(change.indices?{settings:candidates[id].settings}:{}),
              placements:describePlacement(family,change.choices)};
          }),offset,limit??4)};
      }
      if (view === "spec") return { ...info, spec:spec.calibration?{...spec,calibration:{...spec.calibration,
        traces:undefined,samples:spec.calibration.traces.map(t=>t.length)}}:requested(record.study),
        ...(record.study.fit?{folds:record.study.fit.folds}:{}), largestDrift, ...(record.study.search?{search:record.study.search}:{}), comparison:record.study.comparison, verification:record.study.verification };
      if (view === "candidates") {
        const pairs=screening(record.study);
        return { ...info, ...page(pairs ? candidates.map((c,i)=>({...c,screening:pairs[i]})) : candidates, offset, limit) };
      }
      if (view==="events") {
        if (index===undefined || !trials[index]?.events) return invalid("Choose a case index with a recorded scenario.");
        const {steps,...events}=trials[index].events;
        return { study, index, exercise:spec.exercise, ...events, ...page(steps,offset,limit) };
      }
      return { ...info, ...page(trials.map(({events,fit,timing,...v},i) => ({ ...v, index: i,
        ...(timing?{timing:timingCounts(timing)}:{}),
        ...(fit?{fit:{rmse:fit.rmse,peak:fit.peak,missed:fit.missed,worst:fit.worst,readings:fit.predicted.length}}:{}), ...(events ? {events:{
        attempts:events.steps.length, fired:events.fired, blocked:events.blocked, misses:events.misses, violations:events.violations
      }} : {}) })).filter((v) =>
        (index===undefined||index===v.index)&&(candidate === undefined || candidate === v.candidate) && (!phase || phase === v.phase)), offset, limit ?? 4) };
    }),
  tool("derive_assembly", "Save an experiment candidate", "Save a confirmed design, exploratory candidate, order, standalone or nested dispatch draft. Never deploys.", true,
    { study: studyId, candidate: z.number().int().nonnegative().optional(),
      order:z.strictObject({index:z.number().int().min(0).max(63),id:identifier}).optional(), dispatch:dispatchWrite.optional() },
    async ({ study, candidate, order, dispatch:turns }, { ctx, repositories }) => {
      const api = studioService(repositories);
      const result = await api.result(ctx, study);
      if(turns && (order || !result.study.schedules || !!turns.both===(candidate!==undefined)))
        return invalid("Choose a schedule study with a candidate or both designs, without an order.");
      if(order && (!result.study.schedules || candidate!==undefined)) return invalid("Choose a schedule study without a candidate.");
      if ((result.study.resilience || result.study.schedules || result.study.search && result.study.spec.axes.length) && (await api.replay(ctx,study)).status!=="matched")
        return invalid("The recorded search no longer reproduces. Inspect the study before deriving a model.");
      if(turns) {
        if (turns.reporting && turns.nested)
          return invalid("Inspect the standalone reporting draft separately from nested service.");
        const reviewed = turns.reporting && parse(reportingWrite, turns.reporting);
        const d = dispatch(result.study, turns.both ? "both" : candidate!,
          { control: turns.control, outside: reviewed?.outside });
        if (reviewed) {
          const report = reportingStudy(d, reviewed.terms);
          const { book, receipt } = await reportingDraft(result, d, report, reviewed.expected);
          return { ...await api.save(ctx, book, result.release), confirmed: false, status: "hold",
            externalActionAuthorized: false, dispatch: receipt };
        }
        const original=await api.version(ctx,result.release);
        if(turns.nested) {
          if(turns.both || candidate===undefined)return invalid("Choose one design to nest the policy.");
          const nested=nestedPolicy({book:original.book,data:result.study,candidate,study,control:d.control,nested:turns.nested});
          if(!nested.book)return invalid("Nested coordination on hold. Inspect dispatch for the failed check.");
          checkTransfer(nested.book);
          return {...await api.save(ctx,nested.book,result.release),confirmed:false,
            dispatch:{ids:d.ids,control:d.control,kept:d.root.kept,nested:turns.nested,
              verified:nested.mode==="observe"?nested.verdict.verified:nested.verdict.status==="verified",
              exercise:nested.verdict.id,path:nested.verdict.path}};
        }
        const book=dispatchBook(d,original.book.time,study);
        checkTransfer(book);
        return {...await api.save(ctx,book,result.release),confirmed:false,
          dispatch:{ids:d.ids,control:d.control,kept:d.root.kept,orders:d.game.outcomes.length,paired:d.paired,verified:d.verified}};
      }
      if(order) {
        const original=await api.version(ctx,result.release);
        const next=keepOrder(assemble(original.book),result.study,order.index,order.id);
        checkTransfer(next);
        return {...await api.save(ctx,next,original.id),order,confirmed:false,
          repeat:repeating(result.study,order.id)};
      }
      if (candidate === undefined && !result.confirmed) invalid("No confirmed winner. Inspect failed cases before naming an exploratory candidate.");
      const choice = result.study.candidates[candidate ?? result.selected] ?? invalid("No such candidate.");
      const original = await api.version(ctx, result.release);
      const next = materialize(assemble(original.book), choice);
      return { ...await api.save(ctx, next, original.id), confirmed: choice.id === result.selected && result.confirmed };
    })
];
