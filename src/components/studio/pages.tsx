"use client";

import dynamic from "next/dynamic";
import { ViewLoading } from "@/components/ui/view-loading";
import { useStudio } from "./context";

const Build = dynamic(() => import("./screens/inspect").then((m) => m.Build), { loading: ViewLoading });
const Sharing = dynamic(() => import("./screens/inspect").then((m) => m.Sharing), { loading: ViewLoading });
const Balance = dynamic(() => import("./screens/inspect").then((m) => m.Balance), { loading: ViewLoading });
const Feedback = dynamic(() => import("./screens/inspect").then((m) => m.Feedback), { loading: ViewLoading });
const Matrix = dynamic(() => import("./screens/inspect").then((m) => m.Matrix), { loading: ViewLoading });
const Impact = dynamic(() => import("./screens/inspect").then((m) => m.Impact), { loading: ViewLoading });
const Source = dynamic(() => import("./screens/inspect").then((m) => m.Source), { loading: ViewLoading });
const Behavior = dynamic(() => import("./screens/inspect").then((m) => m.Behavior), { loading: ViewLoading });
const Tuning = dynamic(() => import("./tuning/study").then(m => m.Tuning), { loading: ViewLoading });
const Sensitivity = dynamic(() => import("./adjoint/sensitivity").then(m => m.Sensitivity), { loading: ViewLoading });
const Checks = dynamic(() => import("./screens/inspect").then((m) => m.Checks), { loading: ViewLoading });

const Timing = dynamic(() => import("./screens/operations").then((m) => m.Timing), { loading: ViewLoading });
const Placement = dynamic(() => import("./screens/operations").then((m) => m.Placement), { loading: ViewLoading });
const States = dynamic(() => import("./screens/operations").then((m) => m.States), { loading: ViewLoading });
const Decisions = dynamic(() => import("./screens/operations").then((m) => m.Decisions), { loading: ViewLoading });
const Evidence = dynamic(() => import("./screens/operations").then((m) => m.Evidence), { loading: ViewLoading });
const StabilityView = dynamic(() => import("./screens/operations").then((m) => m.StabilityView), { loading: ViewLoading });
const SignalView = dynamic(() => import("./screens/operations").then((m) => m.SignalView), { loading: ViewLoading });
const JointView = dynamic(() => import("./screens/operations").then((m) => m.JointView), { loading: ViewLoading });
const AdaptiveView = dynamic(() => import("./screens/operations").then((m) => m.AdaptiveView), { loading: ViewLoading });
const OperatingLimits = dynamic(() => import("./screens/operations").then((m) => m.OperatingLimits), { loading: ViewLoading });
const Sizing = dynamic(() => import("./screens/operations").then((m) => m.Sizing), { loading: ViewLoading });
const Sweep = dynamic(() => import("./screens/operations").then((m) => m.Sweep), { loading: ViewLoading });
const Experiment = dynamic(() => import("./screens/operations").then((m) => m.Experiment), { loading: ViewLoading });
const Capacity = dynamic(() => import("./screens/operations").then((m) => m.Capacity), { loading: ViewLoading });
const Response = dynamic(() => import("./screens/operations").then((m) => m.Response), { loading: ViewLoading });
const Transition = dynamic(() => import("./screens/operations").then((m) => m.Transition), { loading: ViewLoading });
const Contributions = dynamic(() => import("./screens/operations").then((m) => m.Contributions), { loading: ViewLoading });
const Reliability = dynamic(() => import("./screens/operations").then((m) => m.Reliability), { loading: ViewLoading });

export function Pages() {
  const { mode, a, exercise, scope } = useStudio();
  if (mode === "Sharing") return <Sharing key={JSON.stringify([a.book,exercise,scope.path])}/>;
  if (mode === "Balance"||mode==="Origins") return <Balance origins={mode==="Origins"} key={JSON.stringify([a.book,exercise,mode])}/>;
  if (mode === "Feedback") return <Feedback />;
  if (mode === "Timing") return <Timing key={JSON.stringify(a.book)} />;
  if (mode === "Placement") return <Placement key={JSON.stringify(a.book)} />;
  if (mode === "Response") return <Response key={JSON.stringify(a.book)}/>;
  if (mode === "Transition") return <Transition key={JSON.stringify([a.book,exercise])}/>;
  if (mode === "Contributions") return <Contributions key={JSON.stringify([a.book,exercise])}/>;
  if (mode === "Behavior") return <Behavior />;
  if (mode === "Matrix") return <Matrix />;
  if (mode === "Impact") return <Impact />;
  if (mode === "States" || mode === "Interfaces" || mode === "Watch" || mode === "Scenarios") return <States />;
  if (mode === "Source") return <Source />;
  if (mode === "Stability") return <StabilityView key={JSON.stringify(a.book)} />;
  if (mode === "Signals") return <SignalView key={JSON.stringify(a.book)} />;
  if (mode === "Joint") return <JointView key={JSON.stringify(a.book)} />;
  if (mode === "Adaptive") return <AdaptiveView key={JSON.stringify(a.book)} />;
  if (mode === "Invariance") return <OperatingLimits />;
  if (mode === "Sizing") return <Sizing key={JSON.stringify(a.book)} />;
  if (mode === "Sweep") return <Sweep key={JSON.stringify(a.book)} />;
  if (mode === "Tuning") return <Tuning key={JSON.stringify(a.book)} />;
  if (mode === "Sensitivity") return <Sensitivity key={JSON.stringify(a.book)} />;
  if (mode === "Checks") return <Checks />;
  if (mode === "Reliability") return <Reliability />;
  if (mode === "Capacity") return <Capacity />;
  if (mode === "Schedules" || mode === "Experiment" || mode === "Architecture" || mode === "Resilience" || mode === "Calibration") return <Experiment key={JSON.stringify(a.book)}/>;
  if (mode === "Decisions") return <Decisions key={JSON.stringify(a.book)} />;
  if (mode === "Evidence") return <Evidence />;
  return <Build />;
}
