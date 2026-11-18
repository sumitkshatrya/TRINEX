import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true
      },
      '/ws': {
        target: 'http://localhost:4000',
        ws: true,
        configure: (proxy) => {
          proxy.on('error', (err: any) => {
            // Ignore ECONNABORTED / ECONNRESET when client or server reconnects
            if (err.code === 'ECONNABORTED' || err.code === 'ECONNRESET') {
              return;
            }
          });
        }
      }
    }
  }
});
