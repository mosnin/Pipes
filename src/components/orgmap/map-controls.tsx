"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";

/** The two choices the map offers: which question to ask, and how deep to look. */
export function MapControls({
  view,
  level,
  views,
  levels,
  href
}: {
  view: string;
  level: number;
  views: Array<{ value: string; label: string }>;
  levels: Array<{ value: string; label: string }>;
  /** Query strings for each choice, built on the server so the URL stays the one source of truth. */
  href: { view: Record<string, string>; level: Record<string, string> };
}): ReactNode {
  const router = useRouter();
  return (
    <div className="flex w-full flex-wrap items-center gap-3">
      <Select
        aria-label="View"
        value={view}
        onValueChange={(v) => router.push(href.view[v])}
        options={views}
        className="w-full sm:w-64"
      />
      {levels.length > 1 ? (
        <Segmented
          label="Depth"
          value={String(level)}
          onValueChange={(v) => router.push(href.level[v])}
          options={levels}
          size="sm"
        />
      ) : null}
    </div>
  );
}
