import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Relative base './' ensures assets work identically on GitHub Pages subpaths,
// Capacitor Android WebView, and root-domain hosts without broken links.
export default defineConfig({
  base: './',
  plugins: [react()],
});
