import type { Page } from '@playwright/test';

/**
 * Finds every place in the page where one of the needles is stored or visible outside a form control's value:
 * the URL, web storage, history state, cookies, the title and every element attribute and text node. Returns
 * human-readable locations; an empty list means no leak.
 *
 * `shown` are values the tool displays as its own result (the Basic-auth token): they may be in the page's text, but in
 * none of the other places, so every check but the one of the page's markup looks for them too.
 */
export async function findLeaks(page: Page, needles: string[], shown: string[] = []): Promise<string[]> {
  const found = await page.evaluate(
    ({ words, shownWords }) => {
      const where: string[] = [];
      const check = (location: string, value: string | null | undefined, includeShown = true): void => {
        if (value === null || value === undefined) return;
        for (const word of includeShown ? [...words, ...shownWords] : words) {
          if (value.includes(word)) where.push(`${location} contains ${word.slice(0, 24)}`);
        }
      };
      check('url', location.href);
      check('title', document.title);
      check('cookie', document.cookie);
      check('history.state', JSON.stringify(history.state));
      for (const [name, store] of [
        ['localStorage', localStorage],
        ['sessionStorage', sessionStorage],
      ] as const) {
        for (let i = 0; i < store.length; i += 1) {
          const key = store.key(i) ?? '';
          check(`${name} key`, key);
          check(`${name}[${key}]`, store.getItem(key));
        }
      }
      for (const element of document.querySelectorAll('*')) {
        for (const attribute of element.attributes) {
          check(`<${element.tagName.toLowerCase()} ${attribute.name}>`, attribute.value);
        }
      }
      // Text nodes, including those of the API example; a textarea's current value is a property, not a node.
      check('document markup', document.documentElement.outerHTML, false);
      return where;
    },
    { words: needles, shownWords: shown },
  );
  return found;
}
