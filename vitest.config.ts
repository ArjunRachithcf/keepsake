import { defineConfig } from 'vitest/config';

/** Every test runs on the tests' own day, not today (test/clock.mjs). */
const execArgv = ['--import', new URL('./test/clock.mjs', import.meta.url).href];

// Two projects: `unit` (pure logic) and `contract` (code checked against the files in contracts/).
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          execArgv,
          include: ['{apps,packages}/*/test/**/*.test.ts'],
          exclude: ['**/*.contract.test.ts', '**/node_modules/**'],
        },
      },
      {
        test: {
          name: 'contract',
          execArgv,
          include: ['{apps,packages}/*/test/**/*.contract.test.ts'],
          exclude: ['**/node_modules/**'],
        },
      },
    ],
  },
});
