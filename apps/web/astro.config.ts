import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import svelte from '@astrojs/svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import type { AstroIntegration } from 'astro';
import { toolSlugsDefine } from './toolSlugs.ts';

/**
 * build.format "file" writes the German home page as de.html, but the server (and any static host) answers
 * "/de/" with de/index.html, and the server redirects "/" to "/de/" for DEFAULT_LOCALE=de. Every URL in the
 * pages is base-absolute, so moving the file changes nothing else.
 */
function localeIndexPages(locales: readonly string[]): AstroIntegration {
  return {
    name: 'tooly:locale-index-pages',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const outDir = fileURLToPath(dir);
        for (const locale of locales) {
          const from = `${outDir}${locale}.html`;
          try {
            await stat(from);
          } catch {
            throw new Error(`expected ${from} in the build output`);
          }
          await mkdir(`${outDir}${locale}`, { recursive: true });
          await rename(from, `${outDir}${locale}/index.html`);
          logger.info(`moved ${locale}.html to ${locale}/index.html`);
        }
      },
    },
  };
}

const CSP_META = /<meta http-equiv="content-security-policy"[^>]*>/i;
const CHARSET_META = /<meta charset="utf-8">/i;

/**
 * Astro's CSP feature inserts its <meta> late in <head>, after the theme script and the canonical links, and has no
 * option for its position. A policy delivered by <meta> only applies to what is parsed after it, so the tag is
 * moved to directly after <meta charset> in every page. Moving it does not change the hashes it lists.
 */
function cspMetaFirst(): AstroIntegration {
  return {
    name: 'tooly:csp-meta-first',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const outDir = fileURLToPath(dir);
        const files = (await readdir(outDir, { recursive: true })).filter((f) => f.endsWith('.html'));
        for (const file of files) {
          const path = join(outDir, file);
          const html = await readFile(path, 'utf8');
          const meta = CSP_META.exec(html)?.[0];
          if (!meta || !CHARSET_META.test(html)) throw new Error(`${file}: no CSP or charset meta to reorder`);
          const moved = html.replace(meta, '').replace(CHARSET_META, (charset) => `${charset}${meta}`);
          await writeFile(path, moved);
        }
        logger.info(`moved the CSP meta first in ${String(files.length)} pages`);
      },
    },
  };
}

export default defineConfig({
  output: 'static',
  // The server substitutes this placeholder with the runtime base path in every text asset at startup.
  base: process.env.BASE_PATH ?? '/__TOOLY_BASE__',
  trailingSlash: 'ignore',
  build: {
    format: 'file',
    assets: '_astro',
    inlineStylesheets: 'never',
  },
  integrations: [svelte(), localeIndexPages(['de']), cspMetaFirst()],
  devToolbar: { enabled: false },
  // No Markdown pages here; Shiki's inline styles would also conflict with the CSP.
  markdown: { syntaxHighlight: false },
  prefetch: false,
  security: {
    csp: {
      algorithm: 'SHA-256',
      directives: [
        "default-src 'self'",
        "img-src 'self' data: blob:",
        "font-src 'self'",
        "connect-src 'self'",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ],
      scriptDirective: { resources: ["'self'"] },
      styleDirective: { resources: ["'self'"] },
    },
  },
  vite: {
    plugins: [tailwindcss()],
    define: toolSlugsDefine,
    // ES module workers (created with { type: 'module' }) can import each tool's manifest as its own chunk.
    worker: { format: 'es' },
    build: {
      // Astro inlines small scripts and Vite small assets; inline content would need a CSP hash and must never
      // carry the base-path placeholder (substituted after the build, which would break the hash).
      assetsInlineLimit: 0,
    },
  },
});
