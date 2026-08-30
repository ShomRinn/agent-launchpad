import '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

/**
 * No test may reach the network. Anything unstubbed throws, so an accidental
 * live call fails the test rather than making it slow or flaky.
 */
beforeEach(() => {
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    throw new Error(`Unstubbed fetch in a frontend test: ${String(input)}`);
  }) as unknown as typeof fetch;
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.localStorage.clear();
});
