import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Mirror the "@/*" path from tsconfig.json, which Vitest does not read.
export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@\//,
        replacement: fileURLToPath(new URL('./', import.meta.url)),
      },
    ],
  },
});
