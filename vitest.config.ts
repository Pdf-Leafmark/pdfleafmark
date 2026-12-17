import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname) },
  },
  test: {
    // PDF logic in lib/pdf/ must stay free of DOM code, so tests run in plain Node.
    environment: "node",
    include: ["lib/**/*.test.ts", "scripts/**/*.test.ts"],
    // Off by default; `pnpm test --coverage` (the "sonar" CI job) writes
    // coverage/lcov.info for SonarQube Cloud (sonar-project.properties).
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "lcov"],
      include: ["lib/**/*.ts", "scripts/**/*.mjs"],
      exclude: ["**/*.test.ts", "lib/pdf/test-fixtures.ts"],
    },
  },
});
