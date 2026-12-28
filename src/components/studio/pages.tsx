"use client";

import { useStudio } from "./context";
import { Build } from "./build";
import { Sharing } from "./sharing/view";
import { Balance } from "./balance/view";
import { Feedback } from "./feedback";
import { Timing } from "./timing";
import { Placement } from "./placement";
import { Response } from "./response";
import { Behavior } from "./behavior";
import { Checks } from "./checks";
import { Reliability } from "./reliability";
import { Capacity } from "./budget";
import { Evidence } from "./evidence";
import { Impact, Matrix } from "./matrix";
import { Source } from "./source";
import { States } from "./states";
import { Decisions } from "./decisions";
import { Sweep } from "./sweep/view";
import {OperatingLimits} from "./invariance/view";
import { Sizing } from "./sizing/view";
import { Experiment } from "./experiment";

export function Pages() {
  const { mode, a, exercise, scope } = useStudio();
  if (mode === "Sharing") return <Sharing key={JSON.stringify([a.book,exercise,scope.path])}/>;
  if (mode === "Balance"||mode==="Origins") return <Balance origins={mode==="Origins"} key={JSON.stringify([a.book,exercise,mode])}/>;
  if (mode === "Feedback") return <Feedback />;
  if (mode === "Timing") return <Timing key={JSON.stringify(a.book)} />;
  if (mode === "Placement") return <Placement key={JSON.stringify(a.book)} />;
  if (mode === "Response") return <Response key={JSON.stringify(a.book)}/>;
  if (mode === "Behavior") return <Behavior />;
  if (mode === "Matrix") return <Matrix />;
  if (mode === "Impact") return <Impact />;
  if (mode === "States" || mode === "Scenarios") return <States />;
  if (mode === "Source") return <Source />;
  if (mode === "Invariance") return <OperatingLimits />;
  if (mode === "Sizing") return <Sizing key={JSON.stringify(a.book)} />;
  if (mode === "Sweep") return <Sweep key={JSON.stringify(a.book)} />;
  if (mode === "Checks") return <Checks />;
  if (mode === "Reliability") return <Reliability />;
  if (mode === "Capacity") return <Capacity />;
  if (mode === "Schedules" || mode === "Experiment" || mode === "Architecture" || mode === "Resilience" || mode === "Calibration") return <Experiment key={JSON.stringify(a.book)}/>;
  if (mode === "Decisions") return <Decisions key={JSON.stringify(a.book)} />;
  if (mode === "Evidence") return <Evidence />;
  return <Build />;
}
