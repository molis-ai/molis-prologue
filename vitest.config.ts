import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "packages/**/test/**/*.test.ts",
      "packages/**/test/**/*.test.mts",
      "Archive/packages/**/test/**/*.test.ts",
      "Archive/packages/**/test/**/*.test.mts",
    ],
    typecheck: {
      enabled: true,
      checker: "tsc",
      include: [
        "packages/**/test/**/*.typecheck.ts",
        "Archive/packages/**/test/**/*.typecheck.ts",
      ],
      tsconfig: "tsconfig.typecheck.json",
    },
    environment: "node",
    reporters: ["default"],
  },
});
