import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error -- plain JavaScript shared by several projects
import { centralDevApi } from './vite-central-dev.js';
// @ts-expect-error -- plain JavaScript shared by several projects
import { devApi } from './vite-dev-api.js';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), centralDevApi(), devApi(['workspace'])],
  server: {
    port: 3000,
    open: false
  }
});
