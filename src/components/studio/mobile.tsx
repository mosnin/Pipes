"use client";

import { SurfaceButton } from "@/components/ui/button";
import { ChevronRight } from "@/components/ui/icon";
import { unitOf } from "@/domain/studio/evaluate";
import { join, within } from "@/domain/studio/format";
import { Spark } from "./plot";
import { ink, reading, terms, useStudio } from "./context";

export function CompactMap() {
  const { a, scope, enter, select, report, step } = useStudio();
  return <div className="st-small-map">
    <h2>{scope.name}</h2>
    <span className="st-muted">{scope.children.size} {scope.children.size === 1 ? "subsystem" : "subsystems"} · {scope.wires.length} local {scope.wires.length === 1 ? "link" : "links"}</span>
    <div className="st-summary">
      {scope.definition.parts.map((p, i) => {
        const path = join(scope.path, p.id);
        const child = a.scopes.get(path);
        const outputs = child?.ports.filter((p) => p.kind === "info_out");
        const key = !child ? path : outputs?.length ? join(path, outputs[0].binds) : a.goals.find((m) => within(m.variable, path))?.variable;
        const data = key && report?.run.series[key];
        return <SurfaceButton surface="studioRow" key={path} onClick={() => child ? enter(path) : select(path)}>
          <span className="st-key" style={{ color: ink(i) }} />
          <span className="st-clip">{p.name}
            <small>{child ? child.definition.parts.length + (child.definition.parts.length === 1 ? " part · " : " parts · ") + child.ports.length + (child.ports.length === 1 ? " port" : " ports") : terms[p.kind]}</small>
          </span>
          {key && data && <><Spark values={data} index={i} />
            <span className="st-mobile-value">{reading(data[step], unitOf(a, key), true)}
              <small>{child && (outputs?.[0]?.name ?? "Output")}</small>
            </span></>}
          <ChevronRight />
        </SurfaceButton>;
      })}
    </div>
  </div>;
}
