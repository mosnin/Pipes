import { z } from "zod";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import { checkTransfer } from "@/domain/cloud/shared-text";
import { fail } from "../../format";
import type { StudyRecord } from "../../release";
import type { Dispatch } from "../dispatch";
import { reportingSchema } from "./model";
import { reportingBook } from "./component";
import { reportingBundle, type ReportingStudy } from "./study";

export const reportingWrite = z.strictObject({
  terms: reportingSchema,
  outside: z.array(z.number().int().min(1).max(12)).max(6).default([]),
  expected: z.string().regex(/^frp_[0-9a-f]{64}$/)
});

/** The same calculation runs on each side of the review boundary. The
 * receipt pins the source, observed outcomes, pricing and actual controller.
 * It is a content comparison, never a grant or a substitute for replay. */
export async function reportingDraft(record: StudyRecord, dispatch: Dispatch, report: ReportingStudy,
  reviewed?: string) {
  const book = reportingBook(report, record.id);
  checkTransfer(book);
  const { control, terms, reserved: outside, ids, cost, verified, histories } = report.summary;
  const payload = { release: record.release, bundle: reportingBundle(dispatch, report, record.id), book };
  const expected = "frp_" + await sha256Hex(canonicalJson(payload));
  if (reviewed !== undefined && reviewed !== expected)
    fail("The reporting review changed. Inspect the delay, controls, prices and evidence again.");
  const options = { control, ...(ids.length === 2 ? { both: true } : {}), reporting: { terms, outside, expected } };
  const draft = { study: record.id, ...(ids.length === 1 ? { candidate: ids[0] } : {}), dispatch: options };
  const receipt = {
    ids, control, verified, cost, histories, expected, delay: terms.delay,
    states: book.definitions[0].protocol!.states.length,
    exercises: book.scenarios!.map(s => s.id)
  };
  return { book, draft, receipt };
}
