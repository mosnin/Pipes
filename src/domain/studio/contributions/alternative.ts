import { assemble, type Assembly } from "../assemble";
import { applySettings, sameContent } from "../composition";
import { fail, type Book } from "../format";

// Compare installed values, never author defaults. A shared station may
// have a local override at an ancestor, or may be mounted several times.
function structure(book:Book) {
  const copy=structuredClone(book);
  for (const d of copy.definitions) for (const p of d.parts) {
    if (p.kind==="constant") p.value=0;
    if (p.kind==="system") delete p.settings;
  }
  return copy;
}

export function installedDifferences(a:Assembly, other:unknown) {
  const b=assemble(other);
  if (!sameContent(structure(a.book),structure(b.book)))
    fail("These systems differ beyond settings. Use the same structure, definitions, seed and clock.");
  const changes=Object.fromEntries([...b.controls].filter(([key,value])=>a.controls.get(key)!==value));
  if (!Object.keys(changes).length) fail("The installed settings already match.");
  const applied=assemble(applySettings(a,changes));
  if (applied.controls.size!==b.controls.size || [...b.controls].some(([key,value])=>applied.controls.get(key)!==value))
    fail("The installed settings could not be reproduced on this draft.");
  return changes;
}
