import {z} from "zod";
const percent=z.number().int().min(0).max(100);
const mix=z.tuple([percent,percent,percent]).refine(p=>p[0]+p[1]+p[2]===100,"Use percentages totaling 100.");
const comparisons=z.number().int().min(2).max(64).optional();
export const mixSchema=z.strictObject({comparisons,mix:mix.default([70,20,10]),shift:percent.default(15)});
export const claimSchema=z.strictObject({comparisons,mix,shift:percent,expected:z.string().regex(/^[0-9a-f]{64}$/)});
