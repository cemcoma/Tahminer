import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Göreli yol: GitHub Pages'te repo adı ne olursa olsun çalışır
  base: './',
});
