import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  define: {
    global: 'globalThis',
    'process.env': {},
  },
  resolve: {
    dedupe: ['@solana/web3.js', '@solana/spl-token', 'bn.js', 'buffer'],
  },
  optimizeDeps: {
    include: ['buffer', 'bs58', '@solana/web3.js', '@solana/spl-token'],
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    commonjsOptions: {
      transformMixedEsModules: true,
    },
  },
});

