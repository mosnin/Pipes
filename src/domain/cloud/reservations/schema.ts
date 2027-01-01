import {z} from "zod";

const slot=z.number().int().min(1).max(25);
const allocation=z.strictObject({
  id:z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/),
  amounts:z.array(z.number().int().min(0).max(1_000_000_000)).min(2).max(4),
  first:slot,last:slot,keep:z.number().int().min(1).max(64)
});
export const poolSchema=z.strictObject({
  capacity:z.number().int().min(0).max(42_000_000_000),
  unit:z.enum(["units","credits","seats","tokens","watts"]),
  cells:z.array(allocation).min(1).max(42)
});
export type Pool=z.infer<typeof poolSchema>;
