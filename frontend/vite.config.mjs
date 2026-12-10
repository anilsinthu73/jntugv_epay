import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'EPAY_');
  return {
  plugins: [react()],
  server: {
    allowedHosts: env.EPAY_TUNNEL_HOST ? [env.EPAY_TUNNEL_HOST] : [],
    proxy: {
      '/api': {
        target: 'https://localhost:4000',
        secure: false
      }
    }
  },
  resolve: {
    dedupe: ['react', 'react-dom']
  },
  build: {
    outDir: 'dist',
    sourcemap: false
  }

  };
});
