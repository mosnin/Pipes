import { defineConfig } from "oxlint";
import outtrue, { withBaseline } from "outtrue";
import baseline from "./lint/design-system-baseline.json" with { type: "json" };

// Design-system rules (outtrue's recommended set) and nothing else:
// correctness and style stay with ESLint. The baseline holds the violations
// that predate these rules. A file may not go over its count, and a file under
// its count fails until the count is lowered, so the baseline only shrinks.
// After fixing violations, rewrite it with `pnpm lint:ds:baseline`.
export default defineConfig(
  withBaseline(
    {
      jsPlugins: [{ name: "design-system", specifier: "outtrue" }],
      categories: { correctness: "off" },
      ignorePatterns: ["tests/**", "convex/_generated/**", "examples/**"],
      settings: {
        "design-system": {
          primitives: "src/components/ui",
        },
      },
      rules: {
        ...outtrue.configs.recommended.rules,
        // Pipes styles with plain CSS classes from src/styles/globals.css, not
        // Tailwind, so the rules that read utility classes have nothing to
        // read. The primitives live in one index file, so name the elements
        // they replace instead of looking for one file per primitive.
        "design-system/no-rebuilt-primitives": [
          "error",
          { elements: { button: "Button", input: "Input", "input[type=hidden]": "", "input[type=file]": "", textarea: "Textarea", select: "Select" } },
        ],
      },
    },
    baseline,
  ),
);
