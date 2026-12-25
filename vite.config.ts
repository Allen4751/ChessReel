import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

function walkDirFiles(dir: string, baseDir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkDirFiles(full, baseDir));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).split(path.sep).join('/');
      if (rel !== 'ota-manifest.json') {
        results.push(rel);
      }
    }
  }
  return results;
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets & ffmpeg core into dist/, then emits ota-manifest.json
      // so deployed builds automatically trigger mobile OTA updates when online.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          const ffmpegCoreDir = path.resolve(__dirname, 'node_modules/@ffmpeg/core/dist/esm');
          const distFfmpeg = path.resolve(distDir, 'ffmpeg');
          if (fs.existsSync(distDir) && fs.existsSync(ffmpegCoreDir)) {
            fs.cpSync(ffmpegCoreDir, distFfmpeg, {recursive: true, force: true});
          }
          const stockfishBinDir = path.resolve(__dirname, 'node_modules/stockfish/bin');
          const distStockfish = path.resolve(distDir, 'stockfish');
          if (fs.existsSync(distDir) && fs.existsSync(stockfishBinDir)) {
            fs.mkdirSync(distStockfish, {recursive: true});
            for (const file of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
              const srcFile = path.join(stockfishBinDir, file);
              if (fs.existsSync(srcFile)) {
                fs.copyFileSync(srcFile, path.join(distStockfish, file));
              }
            }
          }

          if (fs.existsSync(distDir)) {
            const relFiles = walkDirFiles(distDir, distDir).sort();
            const fileEntries = relFiles.map((relPath) => {
              const buf = fs.readFileSync(path.join(distDir, relPath));
              const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
              return {
                path: relPath,
                size: buf.length,
                sha256,
              };
            });

            const bundleHasher = crypto.createHash('sha256');
            for (const entry of fileEntries) {
              bundleHasher.update(`${entry.path}:${entry.size}:${entry.sha256}\n`);
            }
            const manifest = {
              // Bump only when the native Android shell changes (new plugin, permission, Capacitor upgrade).
              // Web-only releases update inside the app without reinstalling.
              nativeVersion: 2,
              version: bundleHasher.digest('hex').slice(0, 12),
              builtAt: new Date().toISOString(),
              ...(process.env.GITHUB_REPOSITORY ? {githubRepo: process.env.GITHUB_REPOSITORY} : {}),
              ...(process.env.GITHUB_SHA ? {commitSha: process.env.GITHUB_SHA.slice(0, 7)} : {}),
              ...(process.env.GITHUB_RUN_NUMBER ? {buildNumber: Number(process.env.GITHUB_RUN_NUMBER)} : {}),
              files: fileEntries,
            };
            fs.writeFileSync(
              path.join(distDir, 'ota-manifest.json'),
              JSON.stringify(manifest, null, 2),
              'utf8',
            );
          }
        },
      },
    ],
    optimizeDeps: {
      exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'],
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
