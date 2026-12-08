"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { CheckmarkCircle, CircleDashes, type JiggiconHandle } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

/**
 * Podium's filled blue check; a dashed circle while not done. When a step
 * turns done while you watch, the check plays its motion once.
 */
export function CheckCircle({ done = true, className }: { done?: boolean; className?: string }): ReactNode {
  const check = useRef<JiggiconHandle>(null);
  const wasDone = useRef(done);
  useEffect(() => {
    if (done && !wasDone.current) check.current?.play();
    wasDone.current = done;
  }, [done]);
  return done ? (
    <span className={cn("inline-flex size-[20px] shrink-0 text-accent drop-shadow-[0_1px_1.5px_rgb(0_0_0/0.12)]", className)}>
      <CheckmarkCircle ref={check} variant="solid" animate="none" aria-hidden className="size-full" />
    </span>
  ) : (
    <span className={cn("inline-flex size-[18px] shrink-0 text-faint", className)}>
      <CircleDashes animate="none" aria-hidden className="size-full" />
    </span>
  );
}
