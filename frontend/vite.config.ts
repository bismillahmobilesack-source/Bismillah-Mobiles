import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, loadEnv, type PluginOption, type ResolvedConfig } from 'vite';
import react from '@vitejs/plugin-react';

type AppTarget = 'customer' | 'owner' | 'all';

function resolveAppTarget(mode: string, env: Record<string, string>): AppTarget {
  const raw = (env.VITE_APP_TARGET || (mode === 'customer' || mode === 'owner' ? mode : '')).toLowerCase();
  if (raw === 'customer') return 'customer';
  if (raw === 'owner') return 'owner';
  return 'all';
}

function ownerRootPlugin(): PluginOption {
  let resolvedOutDir = path.resolve('dist');
  return {
    name: 'owner-root-index',
    configResolved(config: ResolvedConfig) {
      resolvedOutDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const ownerHtmlPath = path.join(resolvedOutDir, 'owner.html');
      const indexHtmlPath = path.join(resolvedOutDir, 'index.html');
      if (fs.existsSync(ownerHtmlPath)) {
        fs.copyFileSync(ownerHtmlPath, indexHtmlPath);
      }
    }
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const target = resolveAppTarget(mode, env);

  const input: Record<string, string> =
    target === 'customer'
      ? { customer: 'index.html' }
      : target === 'owner'
        ? { owner: 'owner.html' }
        : { customer: 'index.html', owner: 'owner.html' };

  const plugins: PluginOption[] = [react()];
  if (target === 'owner') {
    plugins.push(ownerRootPlugin());
  }

  return {
    plugins,
    build: {
      outDir: 'dist',
      sourcemap: false,
      rollupOptions: {
        input
      }
    }
  };
});
