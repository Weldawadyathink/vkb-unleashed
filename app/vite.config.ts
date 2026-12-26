import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { handbook } from './scripts/handbook.ts';

// Relative assets work under both the Pages repository path and Electron's secure scheme.
export default defineConfig({ base: './', plugins: [react(), handbook()] });
