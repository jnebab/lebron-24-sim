/// <reference types="vitest" />
import { defineConfig, configDefaults } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  // Worktrees under .claude/ carry their own copies of the tests; do not collect them from the repo root.
  test: { exclude: [...configDefaults.exclude, '.claude/**'] },
});
