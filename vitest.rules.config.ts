import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/firestore.rules.test.ts'],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
    env: {
      VITE_FIREBASE_PROJECT_ID: 'mindra-490a6',
      VITE_FIREBASE_FIRESTORE_DATABASE_ID: 'ai-studio-e4d41b65-50be-4a43-bb17-5d3c4f4bae01',
    },
  },
});
