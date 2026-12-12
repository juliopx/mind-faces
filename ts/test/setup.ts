import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';

// vitest runs with globals: false, so React Testing Library cannot register its own cleanup: a jsdom
// suite unmounts what it rendered after each test. A Node suite has no document and skips it.
afterEach(async () => {
  if (typeof document === 'undefined') return;
  const { cleanup } = await import('@testing-library/react');
  cleanup();
});
