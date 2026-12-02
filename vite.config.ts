import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  // The in-browser language model runtime (~6 MB) is its own chunk, loaded only when used.
  build: { chunkSizeWarningLimit: 6500 },
});
