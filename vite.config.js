import { defineConfig } from 'vite'

export default defineConfig({
  base: '/war-chips/',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('three') || id.includes('three/addons')) {
            return 'vendor-three';
          }
        },
      },
    },
  },
})
