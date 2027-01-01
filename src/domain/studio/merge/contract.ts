import {z} from "zod";
import {identifier} from "../format";
import {SIDES} from "./reconcile";

export const resolutionFields={
  picks:z.record(z.string().regex(/^c[1-9][0-9]{0,5}$/),z.enum(SIDES))
    .refine(v=>Object.keys(v).length<=256,"Choose up to 256 resolutions per review.").default({}),
  scenario:identifier.optional(),
  stamp:z.string().regex(/^fm_[0-9a-f]{64}$/),
  expected:z.string().regex(/^fr_[0-9a-f]{64}$/)
};
export const sourceId=z.string().regex(/^fs_[0-9a-f]{64}$/);
export const saveMerge=z.strictObject({
  base:sourceId,left:sourceId,right:sourceId,...resolutionFields,
  acknowledge:z.boolean().default(false)
});
export type SaveMerge=z.input<typeof saveMerge>;
