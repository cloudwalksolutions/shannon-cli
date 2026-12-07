import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    unstubEnvs: true,
    coverage: {
      include: ["cmd/agent/extensions/**/*.ts", "cmd/agent/lib/**/*.ts"],
      reporter: ["text"],
      thresholds: { statements: 97, branches: 93, functions: 94, lines: 98 },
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
