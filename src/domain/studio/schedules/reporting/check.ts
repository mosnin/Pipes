import { z } from "zod";
import { checkedJson } from "@/domain/cloud/checked-json";
import { canonicalJson } from "@/domain/runs/version";
import { fail } from "../../format";
import { assignment, type Dispatch } from "../dispatch";
import { reportingSchema } from "./model";
import { reportingStudy, reportingBundle } from "./study";

export const maxReportingBytes = 512 * 1024;

const terms = z.object({
  summary: z.object({
    terms: reportingSchema,
    control: z.array(z.number().int().min(1).max(12)).max(6)
  })
});

/** Read only a small set of inputs from the file. Keep the active outcomes,
 * reservations and study. Rebuild everything else, including all alternative
 * costs, the obstruction or policy, and the external-action hold. */
export function checkReporting(d: Dispatch, text: string, study?: string) {
  if (text.length > maxReportingBytes || new TextEncoder().encode(text).length > maxReportingBytes)
    fail("Choose a reporting study up to 512 KiB.");
  const raw = checkedJson(text);
  const parsed = terms.safeParse(raw);
  if (!parsed.success) fail("Choose a Study JSON file from Reporting delay.");
  const { control, terms: pricing } = parsed.data.summary;
  const target = { ...d, ...assignment(d.game, { control, outside: d.outside }) };
  const report = reportingStudy(target, pricing);
  if (canonicalJson(reportingBundle(target, report, study)) !== canonicalJson(raw))
    fail("The file differs from this study. Check the design, outcomes, reservations and evidence.");
  return report.summary;
}
