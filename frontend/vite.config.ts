import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@signet/engine': path.resolve(__dirname, '../src/engine'),
    },
  },
  server: {
    fs: {
      allow: [
        __dirname,
        path.resolve(__dirname, '../src/engine'),
        path.resolve(__dirname, '../src/presentation.ts'),
        path.resolve(__dirname, '../src/summary.ts'),
        path.resolve(__dirname, '../src/adapter'),
        path.resolve(__dirname, '../seed'),
      ],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
