// Next.js 16's lint rules come as a ready flat config, so they are imported
// straight in. (Up to Next.js 15 they were the old `.eslintrc` style and had
// to go through `FlatCompat` from `@eslint/eslintrc`; with 16 that path
// crashes with "Converting circular structure to JSON".)
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

// Next.js 16's rules bring a new React hooks plugin (5.2 to 7.1) with checks
// written for the React Compiler. All of them are on, including the three
// that were off from 1 to 5 Nov 2026 (`set-state-in-effect`, `purity`,
// `refs`): their 14 places were fixed one component at a time (OBR-017).
// Two places keep a one-line `eslint-disable-next-line` with its reason
// (the plan form's automatic pick, and the public theme switch before
// paint). Never switch a rule off for a whole file or the project.
const eslintConfig = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      ".next-build/**",
      ".open-next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
      // Git-ignored screenshots and one-off check scripts from audits.
      "screens/**",
      // Git-ignored tool folders: check scratch (logs, test builds, probe
      // specs) and wrangler's local state and bundles.
      ".build/**",
      ".wrangler/**",
    ],
  },
];

export default eslintConfig;
