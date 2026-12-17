import { build } from 'vite';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ui = resolve(here, '../../ui/src');
const preferences = new Set(['components/layout/Sidebar.tsx', 'components/ui/OverlayScrollbar.tsx', 'hooks/useLayoutAnimationMs.ts']);

await build({
  configFile: false,
  esbuild: { jsx: 'automatic' },
  base: './',
  publicDir: false,
  resolve: { alias: [
    { find: /^@\/lib\/i18n$/, replacement: join(ui, 'personal/layoutBindings.ts') },
    { find: /^@\/stores\/useUIStore$/, replacement: join(ui, 'personal/layoutBindings.ts'), customResolver(path, importer) {
      if (!importer || !preferences.has(relative(ui, importer).replaceAll('\\', '/'))) {
        throw new Error('Unsupported desktop state consumer: ' + importer);
      }
      return path;
    } },
    { find: '@', replacement: ui },
  ] },
  build: {
    target: 'esnext',
    outDir: join(here, 'build/app'),
    emptyOutDir: false,
    modulePreload: false,
    cssCodeSplit: false,
    assetsInlineLimit: 10_000_000,
    rollupOptions: {
      input: join(ui, 'personal/renderer.tsx'),
      output: { inlineDynamicImports: true, entryFileNames: 'renderer.js', assetFileNames: 'renderer.[ext]' },
    },
  },
});
