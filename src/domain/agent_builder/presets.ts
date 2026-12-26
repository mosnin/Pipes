import { z } from "zod";

export const BuilderPresetId = z.enum([
  "architecture_first_preset", "fast_draft_preset", "cautious_review_preset", "subsystem_heavy_preset", "template_first_preset"
]);
export type BuilderPreset = z.infer<typeof BuilderPresetId>;

export const presets = [
  { id: "architecture_first_preset", name: "Architecture first", batchingPosture: "balanced", reviewHint: "standard",
    direction: "Map dependencies and interfaces before proposing edits.", limit: 5 },
  { id: "fast_draft_preset", name: "Fast draft", batchingPosture: "large_batches", reviewHint: "light",
    direction: "Propose the smallest working path first. Keep the explanation short.", limit: 10 },
  { id: "cautious_review_preset", name: "Cautious review", batchingPosture: "small_batches", reviewHint: "strict",
    direction: "Describe the risks and a rollback plan. Hold each edit for review.", limit: 2 },
  { id: "subsystem_heavy_preset", name: "Subsystem heavy", batchingPosture: "balanced", reviewHint: "standard",
    direction: "Separate independent subsystems. Check their handoffs and failure paths.", limit: 5 },
  { id: "template_first_preset", name: "Template first", batchingPosture: "small_batches", reviewHint: "standard",
    direction: "Look for reusable patterns before adding new steps. Identify gaps.", limit: 2 }
] as const;

export const presetFor = (value?: string) => presets.find((preset) => preset.id === value) ?? presets[0];
