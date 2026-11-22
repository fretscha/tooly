import type { Page } from '@playwright/test';

/** The output of a form tool (components/FormOutput.svelte): the result section, or the text output's textarea. */
const FORM_RESULT = '#tool-root section[aria-labelledby$="-output-title"], #tool-root textarea[id$="-output"]';

/**
 * Finds every place in the page where one of the needles is stored or visible outside a form control's value:
 * the URL, web storage, history state, cookies, the title and every element attribute and text node. Returns
 * human-readable locations; an empty list means no leak.
 *
 * `shown` are values the tool displays as its own result (the Basic-auth token): they may be in the text of the result
 * element (`result`, a CSS selector), but nowhere else, so every check looks for them too and the markup is checked
 * once more with the result element taken out.
 */
export async function findLeaks(
  page: Page,
  needles: string[],
  shown: string[] = [],
  result = FORM_RESULT,
): Promise<string[]> {
  const found = await page.evaluate(
    ({ words, shownWords, resultSelector }) => {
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
      if (shownWords.length > 0) {
        // A copy, so the page itself is not changed; a selector that matches nothing leaves the shown value in place.
        const copy = document.documentElement.cloneNode(true) as HTMLElement;
        for (const element of copy.querySelectorAll(resultSelector)) element.remove();
        for (const word of shownWords) {
          if (copy.outerHTML.includes(word))
            where.push(`document markup outside the result contains ${word.slice(0, 24)}`);
        }
      }
      return where;
    },
    { words: needles, shownWords: shown, resultSelector: result },
  );
  return found;
}
