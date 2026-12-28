import { z } from "zod";
import { assemble, type Assembly } from "./assemble";
import { here, isolate, prune } from "./composition";
import { fail, operatingSchema, identifier, contractSchema, protocolSchema, linkSchema, measureSchema, partSchema, portSchema, type Book } from "./format";

export const editSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("operating"), value: operatingSchema.nullable() }),
  z.strictObject({ op: z.literal("contract"), value: contractSchema }),
  z.strictObject({ op: z.literal("uncheck"), id: identifier }),
  z.strictObject({ op: z.literal("protocol"), value: protocolSchema.nullable() }),
  z.strictObject({ op: z.literal("describe"), name: z.string().trim().min(1).max(120), note: z.string().trim().max(1000).optional() }),
  z.strictObject({ op: z.literal("part"), value: partSchema }),
  z.strictObject({ op: z.literal("remove"), id: identifier }),
  z.strictObject({ op: z.literal("port"), value: portSchema }),
  z.strictObject({ op: z.literal("close"), id: identifier }),
  z.strictObject({ op: z.literal("link"), value: linkSchema, index: z.number().int().nonnegative().optional() }),
  z.strictObject({ op: z.literal("unlink"), index: z.number().int().nonnegative() }),
  z.strictObject({ op: z.literal("measure"), value: measureSchema, index: z.number().int().nonnegative().optional() }),
  z.strictObject({ op: z.literal("forget"), index: z.number().int().nonnegative() })
]);
export type Edit = z.input<typeof editSchema>;

function replace<T extends { id: string }>(items: T[], value: T) {
  const index = items.findIndex((item) => item.id === value.id);
  if (index < 0) items.push(value); else items[index] = value;
}
function remove(items: unknown[], i: number) {
  if (i < 0 || i >= items.length) fail("This entry no longer exists.");
  items.splice(i, 1);
}
function replaceIndex<T>(items: T[], index: number | undefined, next: T) {
  if (index === undefined) items.push(next);
  else if (index < items.length) items[index] = next;
  else fail("This entry no longer exists.");
}

/** Mutate a private copy. Multi-part changes validate together so feedback
 * loops can be added atomically. Source definitions remain immutable. */
export function editDefinition(a: Assembly, path: string, edits: Edit[], local = false): Book {
  const checked = z.array(editSchema).min(1).max(256).safeParse(edits);
  if (!checked.success) fail(checked.error.issues.slice(0, 4).map((i) => i.path.slice(1).join(".") + " · " + i.message).join(" / "));
  const state = local ? assemble(isolate(a, path)) : a;
  const source = here(state, path);
  const book = structuredClone(state.book);
  const d = book.definitions.find((d) => d.id === source.definition.id)!;
  for (const change of checked.data) {
    switch (change.op) {
      case "contract": replace(d.contracts ??= [], change.value); break;
      case "uncheck": {
        const items = d.contracts ?? [];
        remove(items,items.findIndex((c)=>c.id===change.id));
        if (!items.length) delete d.contracts;
        break;
      }
      case "operating": if(change.value)d.operating=change.value;else delete d.operating;break;
      case "protocol": if (change.value) d.protocol = change.value; else delete d.protocol; break;
      case "describe": d.name = change.name; d.note = change.note || undefined; break;
      case "part":
        if (d.order && !d.order.includes(change.value.id)) d.order.push(change.value.id);
        replace(d.parts, change.value);
        break;
      case "remove": {
        const cut = (v: string) => v.split(".")[0] === change.id;
        remove(d.parts, d.parts.findIndex((v) => cut(v.id)));
        d.links = d.links.filter((e) => !cut(e.from) && !cut(e.to));
        d.ports = d.ports.filter((p) => !cut(p.binds));
        d.measures = d.measures.filter((m) => !cut(m.path));
        if (d.order) d.order = d.order.filter((k) => k !== change.id);
        break;
      }
      case "port": replace(d.ports, change.value); break;
      case "close": remove(d.ports, d.ports.findIndex((p) => p.id === change.id)); break;
      case "link": replaceIndex(d.links, change.index, change.value); break;
      case "unlink": remove(d.links, change.index); break;
      case "measure": replaceIndex(d.measures, change.index, change.value); break;
      case "forget": remove(d.measures, change.index); break;
    }
  }
  return assemble(prune(book)).book;
}
