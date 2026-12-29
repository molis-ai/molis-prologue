import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "packages/**/test/**/*.test.ts",
      "packages/**/test/**/*.test.mts",
    ],
    typecheck: {
      enabled: true,
      checker: "tsc",
      include: [
        "packages/**/test/**/*.typecheck.ts",
      ],
      tsconfig: "tsconfig.typecheck.json",
    },
    environment: "node",
    globalSetup: ["scripts/vitest-temporary.mjs"],
    reporters: ["default"],
  },
});
