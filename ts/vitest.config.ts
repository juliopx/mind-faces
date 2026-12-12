import { defineConfig } from 'vitest/config';

// The pure code's tests run in Node. A test that needs the DOM (the cube, the React face) opts in per
// file with a `// @vitest-environment jsdom` docblock. The setup adds the DOM matchers and unmounts
// what a React test rendered; JSX is React's automatic runtime, as in the package's tsconfig.
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  test: {
    environment: 'node', include: ['test/**/*.test.{ts,tsx}'], setupFiles: ['./test/setup.ts'],
  },
});
