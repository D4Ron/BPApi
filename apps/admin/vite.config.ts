import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Built into dist/ and served by the API at /admin (same origin, so cookies stay simple).
export default defineConfig({
  base: '/admin/',
  plugins: [react(), tailwindcss()],
  server: {
    port: 4101,
    strictPort: true,
    proxy: { '/v1': 'http://localhost:4100' },
  },
  build: { outDir: 'dist', sourcemap: false },
});
