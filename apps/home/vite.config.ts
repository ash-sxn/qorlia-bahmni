/// <reference types='vitest' />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import dts from 'vite-plugin-dts';
import * as path from 'node:path';

export default defineConfig(({ mode }) => ({
  root: __dirname,
  cacheDir: '../../node_modules/.vite/apps/home',
  publicDir: 'public',
  // Library mode leaves this unreplaced, so development-only branches, such as
  // the one that requires the synthetic fixtures, would survive into the bundle.
  define: {
    'process.env.NODE_ENV': JSON.stringify(mode),
    // A demo build (QORLIA_SAMPLE_CONTENT=true) keeps the labelled sample cases
    // and referral entries, so a showcase has something to open. Real hospitals
    // never set it.
    'process.env.QORLIA_SAMPLE_CONTENT': JSON.stringify(
      process.env['QORLIA_SAMPLE_CONTENT'] ?? '',
    ),
  },
  css: {
    modules: process.env['VITEST']
      ? {}
      : {
          generateScopedName: '[name]_[local]__[hash:base64:5]',
        },
  },
  plugins: [
    react(),
    dts({
      entryRoot: 'src',
      tsconfigPath: path.join(__dirname, 'tsconfig.lib.json'),
    }),
  ],
  build: {
    outDir: './dist',
    emptyOutDir: true,
    reportCompressedSize: true,
    copyPublicDir: true,
    commonjsOptions: { transformMixedEsModules: true },
    lib: {
      entry: 'src/index.ts',
      name: '@bahmni/home-app',
      fileName: 'index',
      formats: ['es' as const],
    },
    rollupOptions: {
      // Fixture files only build data. Treating them as free of side effects lets
      // the bundler drop them from a real hospital's build when nothing uses them.
      treeshake: {
        moduleSideEffects: (id: string) => !id.includes('/__fixtures__/'),
      },
      external: [
        'react',
        'react-dom',
        'react/jsx-runtime',
        'react-router-dom',
        '@tanstack/react-query',
        /^@carbon\/styles/,
      ],
    },
  },
}));
