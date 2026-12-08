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
      ignorePatterns: ["tests/**", "convex/_generated/**", "examples/**", "src/components/jiggicons/**"],
      settings: {
        "design-system": {
          primitives: "src/components/ui",
        },
      },
      rules: {
        ...outtrue.configs.recommended.rules,
        // Name the elements the primitives in src/components/ui replace, so a
        // hand-built control is caught whichever file it is in. The baseline
        // was rewritten when the Podium design system (Tailwind) arrived with
        // the workflow runtime; it holds that UI's existing violations.
        "design-system/no-rebuilt-primitives": [
          "error",
          { elements: { button: "Button", input: "Input", "input[type=hidden]": "", "input[type=file]": "", textarea: "Textarea", select: "Select" } },
        ],
        // Icons come through src/components/ui/icon, which re-exports Jiggicons.
        "design-system/icon-button-label": ["error", { libraries: ["@/components/ui/icon"] }],
        "design-system/one-way-imports": ["error", { layers: ["src/components/jiggicons", "src/components/ui", "src/components", "src/app"] }],
      },
    },
    baseline,
  ),
);
