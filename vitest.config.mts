import path from 'path';
import { defineConfig } from 'vitest/config';

/**
 * Frontend test setup.
 *
 * Deliberately no @vitejs/plugin-react: it currently requires Vite 8 while
 * vitest ships 7. esbuild's automatic JSX transform covers component tests
 * without the peer conflict.
 *
 * Backend tests live in backend/ and have their own two configs.
 */
export default defineConfig({
  esbuild: {
    jsx: 'automatic',
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
    restoreMocks: true,
    css: false,
  },
});
