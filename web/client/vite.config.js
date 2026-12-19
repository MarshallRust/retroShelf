import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the React app runs on 5173 and hands /api and /covers to the Express server on 4000.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        // The API refuses requests whose Origin is not its own address. Tell it the address the browser used.
        configure: (proxy) => proxy.on('proxyReq', (proxyReq, req) => {
          if (req.headers.host) proxyReq.setHeader('x-forwarded-host', req.headers.host);
        }),
      },
      '/covers': 'http://localhost:4000',
    },
  },
});
