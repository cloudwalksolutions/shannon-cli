import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    unstubEnvs: true,
    coverage: {
      include: ["cmd/agent/extensions/**/*.ts"],
      reporter: ["text"],
      thresholds: { statements: 94, branches: 86, functions: 90, lines: 95 },
    },
    projects: [
      {
        test: {
          name: "unit",
          include: ["test/**/*.test.ts"],
          exclude: [...configDefaults.exclude, "test/**/*.integration.test.ts", "test/fixtures/**"],
        },
      },
      {
        test: {
          name: "integration",
          include: ["test/**/*.integration.test.ts"],
          testTimeout: 300_000,
        },
      },
    ],
  },
});
