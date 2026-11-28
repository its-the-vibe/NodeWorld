import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/ws': {
        target: 'ws://127.0.0.1:8080',
        ws: true,
        configure(proxy) {
          proxy.on('proxyReqWs', (proxyReq, req, socket) => {
            const host = req.headers.host;
            if (!['localhost:5173', '127.0.0.1:5173'].includes(host) ||
                req.headers.origin !== `http://${host}`) {
              proxyReq.destroy();
              socket.destroy();
            }
          });
        },
      },
    },
  },
});
