import { REFERENCE_VOCABULARY, TERM_CATEGORIES, TERMS } from "@/domain/dynamics";
import { ok } from "@/lib/api/workflow";

/** The system dynamics glossary. Public reference text, the same for everyone. */
export async function GET() {
  return ok({ reference: REFERENCE_VOCABULARY, categories: TERM_CATEGORIES, terms: TERMS });
}
