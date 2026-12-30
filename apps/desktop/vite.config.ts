import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      // Tauri rebuilds write into src-tauri/target while the dev server runs;
      // watching it makes the watcher die with EBUSY on Windows.
      ignored: ['**/src-tauri/**', '**/target/**']
    }
  },
  build: {
    target: 'es2022',
    sourcemap: false
  }
})
