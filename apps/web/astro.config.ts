import { createRequire } from 'node:module';
import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import svelte from '@astrojs/svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import type { AstroIntegration } from 'astro';
import { toolSlugsDefine } from './toolSlugs.ts';
import { NOTICE_FILE, webNotice } from './scripts/notices.ts';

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

/**
 * micromark reads HTML entities through decode-named-character-reference, whose `browser` export builds the table
 * from a DOM element at load time (`document.createElement`). A module worker has no document, so the Markdown
 * tool would fail the moment it loaded. This resolves the package the way Node does, to the plain entity table that
 * its `worker` and `default` exports name: it needs no DOM and decodes the same entities.
 */
function entitiesWithoutDom() {
  return {
    name: 'tooly:entities-without-dom',
    enforce: 'pre' as const,
    resolveId(source: string, importer: string | undefined): string | null {
      if (source !== 'decode-named-character-reference' || importer === undefined) return null;
      return createRequire(importer).resolve(source);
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

interface BundleChunk {
  moduleIds?: readonly string[];
}

/**
 * THIRD_PARTY_LICENSES.txt for the static build. A Vite plugin records the modules of every chunk of the client
 * environment, whose worker bundles are built in it too; the prerender bundle is left out because its code stays on
 * the build machine. When the build is done the notice is written from their packages plus ASSET_PACKAGES. A package
 * that the licence policy refuses, or that ships no licence text, fails the build.
 */
function thirdPartyNotice() {
  const moduleIds = new Set<string>();
  const plugin = (bundle: string) => ({
    name: `tooly:third-party-modules-${bundle}`,
    generateBundle(this: { environment?: { name: string } }, _options: unknown, chunks: Record<string, BundleChunk>) {
      if (this.environment?.name !== 'client') return;
      for (const chunk of Object.values(chunks)) for (const id of chunk.moduleIds ?? []) moduleIds.add(id);
    },
  });
  const integration: AstroIntegration = {
    name: 'tooly:third-party-notice',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const text = webNotice(moduleIds, fileURLToPath(new URL('.', import.meta.url)));
        await writeFile(join(fileURLToPath(dir), NOTICE_FILE), text);
        logger.info(`wrote ${NOTICE_FILE} from ${String(moduleIds.size)} modules`);
      },
    },
  };
  return { plugin, integration };
}

const notice = thirdPartyNotice();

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
  integrations: [svelte(), localeIndexPages(['de']), cspMetaFirst(), notice.integration],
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
        "media-src 'self' blob:",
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
    plugins: [tailwindcss(), notice.plugin('client')],
    define: toolSlugsDefine,
    // ES module workers (created with { type: 'module' }) can import each tool's manifest as its own chunk.
    worker: { format: 'es', plugins: () => [entitiesWithoutDom(), notice.plugin('worker')] },
    build: {
      // Astro inlines small scripts and Vite small assets; inline content would need a CSP hash and must never
      // carry the base-path placeholder (substituted after the build, which would break the hash).
      assetsInlineLimit: 0,
    },
  },
});
