import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // Relative asset paths so the built site works at
  // username.github.io/repo-name/, under a custom domain, and in local preview.
  // Vite content-hashes every JS/CSS asset filename, which is the
  // cache-busting mechanism for returning browsers (guard-tested).
  base: './',
  plugins: [tailwindcss()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
