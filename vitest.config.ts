import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      // The rules engine and the server. The browser pages are covered by scripts/e2e.cjs instead.
      include: ['src/shared/**/*.ts', 'src/server/**/*.ts'],
      // index.ts only starts the server; reference.ts is static rules text.
      exclude: ['src/server/index.ts', 'src/shared/reference.ts'],
      reporter: ['text-summary', 'text'],
      reportsDirectory: 'coverage',
      // `npm run test:coverage` fails if the tests stop reaching this much of the code.
      thresholds: { statements: 97, branches: 92, functions: 96, lines: 98 },
    },
  },
});
