import { cp, mkdir } from 'node:fs/promises';
import { build as buildClient } from 'vite';
import { build as buildNode } from 'esbuild';

await buildClient();
await buildNode({
  entryPoints: ['src/server/index.ts'],
  outfile: 'miniapp/node/server.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  drop: ['console'],
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  plugins: [
    {
      name: 'playwright-runtime',
      setup(builder) {
        builder.onResolve({ filter: /^playwright-core$/ }, () => ({
          path: './vendor/playwright-core/index.mjs',
          external: true,
        }));
      },
    },
  ],
});
await mkdir('miniapp/node/vendor', { recursive: true });
await cp('node_modules/playwright-core', 'miniapp/node/vendor/playwright-core', {
  recursive: true,
});
console.log('Mini App 已构建，包含 Playwright 驱动，不下载浏览器');
