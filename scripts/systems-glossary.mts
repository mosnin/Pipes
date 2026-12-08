/**
 * Writes docs/systems_glossary.md from src/domain/dynamics/vocabulary.ts.
 *
 *   npx tsx scripts/systems-glossary.mts
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { renderGlossary } from "../src/domain/dynamics/glossary";

writeFileSync(path.join(process.cwd(), "docs", "systems_glossary.md"), renderGlossary());
