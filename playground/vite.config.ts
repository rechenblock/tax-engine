import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };

/** The built page may load its own files and nothing else; `connect-src 'none'` is the promise that nothing is sent, kept by the browser. */
export const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'none'; base-uri 'none'; form-action 'none'";

const policy: Plugin = {
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' }],
};

const src = fileURLToPath(new URL('../src', import.meta.url));
const ENGINE_SOURCE = [
  { find: /^@rechenblock\/tax-engine$/, replacement: `${src}/index.ts` },
  { find: /^@rechenblock\/tax-engine\/(\w+)$/, replacement: `${src}/$1/index.ts` },
];

export default defineConfig(({ command }) => ({
  base: '/tax-engine/',
  plugins: [react(), policy],
  define: { __ENGINE_VERSION__: JSON.stringify(version) },
  // while working on the engine the page follows its source; the built page uses the package as npm would install it
  resolve: command === 'serve' ? { alias: ENGINE_SOURCE } : {},
  build: { target: 'es2023', modulePreload: { polyfill: false }, chunkSizeWarningLimit: 1500 },
  server: { port: 5180, fs: { allow: ['..'] } },
  preview: { port: 5181 },
}));
