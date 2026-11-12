import { isToolVisible } from '../lib/catalog.ts';
import { loadPublicConfig, type CustomLink, type PublicConfig } from '../lib/config.ts';

/**
 * Applies the server's runtime config to the prerendered page. Markup contract (set by the Astro pages):
 *   [data-tool-entry][data-slug][data-server-only]  a card or nav entry; hidden when the tool is not available
 *   [data-tool-group]                               a category; hidden when none of its entries is visible
 *   [data-tool-page][data-slug][data-server-only]   a tool page, with [data-notice="disabled" | "server-off"]
 *   [data-custom-links]                             a nav block that receives the configured custom links
 * Server-only entries are prerendered hidden, so with no config (static host, failed fetch) nothing flashes.
 */
function applyVisibility(config: PublicConfig): void {
  for (const entry of document.querySelectorAll<HTMLElement>('[data-tool-entry]')) {
    entry.hidden = !isToolVisible(
      { slug: entry.dataset['slug'] ?? '', serverOnly: entry.dataset['serverOnly'] === 'true' },
      config,
    );
  }
  for (const group of document.querySelectorAll<HTMLElement>('[data-tool-group]')) {
    group.hidden = group.querySelector('[data-tool-entry]:not([hidden])') === null;
  }
}

function applyToolPage(config: PublicConfig): void {
  const page = document.querySelector<HTMLElement>('[data-tool-page]');
  if (!page) return;
  const slug = page.dataset['slug'] ?? '';
  const notice = config.toolsDisabled.includes(slug)
    ? 'disabled'
    : page.dataset['serverOnly'] === 'true' && !config.serverTools
      ? 'server-off'
      : undefined;
  for (const element of page.querySelectorAll<HTMLElement>('[data-notice]')) {
    element.hidden = element.dataset['notice'] !== notice;
  }
  const root = document.getElementById('tool-root');
  if (root) root.hidden = notice !== undefined;
}

// Labels and URLs come from config.json: text nodes only, and links were re-validated as http(s) by the loader.
function renderCustomLinks(links: readonly CustomLink[]): void {
  for (const container of document.querySelectorAll<HTMLElement>('[data-custom-links]')) {
    const list = container.querySelector('ul');
    if (!list) continue;
    list.replaceChildren(
      ...links.map((link) => {
        const anchor = document.createElement('a');
        anchor.href = link.url;
        anchor.rel = 'noopener noreferrer';
        anchor.target = '_blank';
        anchor.textContent = link.label;
        const item = document.createElement('li');
        item.append(anchor);
        return item;
      }),
    );
    container.hidden = links.length === 0;
  }
}

void loadPublicConfig().then((config) => {
  applyVisibility(config);
  applyToolPage(config);
  renderCustomLinks(config.customLinks);
});
