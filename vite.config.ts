import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Relative base so the build works under a GitHub Pages project path (/<repo>/).
export default defineConfig({ base: './', plugins: [react(), tailwindcss()] });
