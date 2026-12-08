import { REFERENCE_VOCABULARY, TERM_CATEGORIES, TERMS, type Term } from "./vocabulary";

/**
 * docs/systems_glossary.md, rendered from the vocabulary. The file is generated:
 * edit vocabulary.ts and run `npx tsx scripts/systems-glossary.mts`. A unit test
 * fails when the two drift.
 */

function engineNote(term: Term): string {
  const e = term.engine;
  if (e.kind === "concept") return `Explained, not computed: ${e.why}`;
  const label = { node: "Node", edge: "Link", analysis: "Analysis", simulation: "Simulation", validation: "Validation", template: "Template" }[e.kind];
  return `${label}: \`${e.ref}\``;
}

export function renderGlossary(): string {
  const lines: string[] = [
    "# System dynamics glossary",
    "",
    "<!-- Generated from src/domain/dynamics/vocabulary.ts by scripts/systems-glossary.mts. Do not edit by hand. -->",
    "",
    "The vocabulary Pipes uses for systems, loops and agent graphs (ADR 0004). Every definition is written in Pipes' own words.",
    "Terms marked Pipes are Pipes' extensions to the reference vocabulary.",
    "",
    `Reference vocabulary: ${REFERENCE_VOCABULARY.citation}`,
    ""
  ];
  const categories = [...TERM_CATEGORIES.map((c) => c.id as string), ...new Set(TERMS.map((t) => t.category))].filter((c, i, all) => all.indexOf(c) === i);
  for (const id of categories) {
    const terms = TERMS.filter((t) => t.category === id);
    if (!terms.length) continue;
    const category = TERM_CATEGORIES.find((c) => c.id === id);
    lines.push(`## ${category?.name ?? id}`, "");
    if (category) lines.push(category.description, "");
    for (const t of terms) {
      lines.push(`### ${t.name}${t.source === "pipes" ? " (Pipes)" : ""}`, "", t.definition, "");
      if (t.aliases.length) lines.push(`- Also called: ${t.aliases.join(", ")}`);
      if (t.notation) lines.push(`- Notation: ${t.notation}`);
      lines.push(`- In Pipes: ${engineNote(t)}`);
      if (t.related.length) lines.push(`- Related: ${t.related.map((r) => TERMS.find((x) => x.id === r)?.name ?? r).join(", ")}`);
      lines.push(`- Id: \`${t.id}\``, "");
    }
  }
  return `${lines.join("\n").trimEnd()}\n`;
}
