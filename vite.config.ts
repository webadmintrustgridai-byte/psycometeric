import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error -- plain JavaScript shared by several projects
import { centralDevApi } from './vite-central-dev.js';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), centralDevApi()],
  server: {
    port: 3000,
    open: false
  }
});
