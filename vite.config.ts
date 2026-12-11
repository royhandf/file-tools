import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  optimizeDeps: {
    exclude: [
      '@jsquash/jpeg',
      '@jsquash/webp',
      '@jsquash/oxipng',
      '@wasmedia/wghostscript',
    ],
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
  },
});
