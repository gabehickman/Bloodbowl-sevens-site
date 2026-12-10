import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Inside Docker (see docker-compose.yml) the dev server must listen on all
// interfaces, and file changes from a Windows/macOS bind mount need polling.
const inDocker = process.env.DOCKER_DEV === '1';

export default defineConfig({
  root: 'src/client',
  publicDir: '../../public',
  plugins: [react()],
  build: { outDir: '../../dist/client', emptyOutDir: true },
  server: {
    port: 5173,
    host: inDocker ? '0.0.0.0' : 'localhost',
    proxy: { '/api': 'http://localhost:3000' },
    watch: inDocker ? { usePolling: true, interval: 300 } : undefined,
  },
});
