import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      'tests/**/*.rules.test.ts',
      'tests/**/*.emulator.test.ts',
    ],
  },
});
