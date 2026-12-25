import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative assets work under both the Pages repository path and Electron's secure scheme.
export default defineConfig({ base: './', plugins: [react()] });
