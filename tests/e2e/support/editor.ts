import { expect, type Locator, type Page } from '@playwright/test';

/** The rich-text tool's parts, by the roles and names a user (or a screen reader) finds them by. */
export function richText(page: Page) {
  return {
    editor: page.getByRole('textbox', { name: 'Rich text', exact: true }),
    toolbar: page.getByRole('toolbar', { name: 'Formatting', exact: true }),
    source: page.getByLabel('HTML source', { exact: true }),
    status: page.getByTestId('rich-text-status'),
    button: (name: string): Locator => page.getByRole('button', { name, exact: true }),
  };
}

/**
 * The editor's document cap (`MAX_DOCUMENT_TEXT` and `MAX_DOCUMENT_BLOCKS` in apps/web/src/tools/rich-text/editor.ts;
 * the e2e package does not import the web app's code).
 */
export const CAP = { text: 25_000, blocks: 1_500 };

/**
 * Whether pasting `text` into an empty editor fits in the document: a paste longer than the text cap (line breaks
 * included) is refused unread, and each run of line breaks starts a paragraph.
 */
export function fitsInEmptyEditor(text: string): boolean {
  return text.length <= CAP.text && text.split(/(?:\r\n?|\n)+/).length <= CAP.blocks;
}

/** The editor is created when the page mounts; the buttons are enabled from then on. */
export async function editorReady(page: Page): Promise<void> {
  await expect(richText(page).editor).toBeVisible();
  await expect(richText(page).button('Bold')).toBeEnabled();
}

/**
 * Pastes the way a browser delivers it: a paste event with both flavours of clipboard data. (The real clipboard needs
 * permissions that a headless browser does not grant, and ProseMirror reads only the event.)
 */
export async function paste(page: Page, data: { html?: string; text?: string }): Promise<void> {
  await richText(page).editor.evaluate((element, payload) => {
    const transfer = new DataTransfer();
    if (payload.html !== undefined) transfer.setData('text/html', payload.html);
    if (payload.text !== undefined) transfer.setData('text/plain', payload.text);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  }, data);
}

/** A drop from outside the editor: the data a browser delivers for dropped text or HTML, at the editor's top left. */
export async function drop(page: Page, data: { html?: string; text?: string }): Promise<void> {
  await richText(page).editor.evaluate((element, payload) => {
    const transfer = new DataTransfer();
    if (payload.html !== undefined) transfer.setData('text/html', payload.html);
    if (payload.text !== undefined) transfer.setData('text/plain', payload.text);
    const box = element.getBoundingClientRect();
    element.dispatchEvent(
      new DragEvent('drop', {
        dataTransfer: transfer,
        bubbles: true,
        cancelable: true,
        clientX: box.x + 5,
        clientY: box.y + 5,
      }),
    );
  }, data);
}

/** A drop of a file, which the editor must ignore. */
export async function dropFile(page: Page): Promise<void> {
  await richText(page).editor.evaluate((element) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'x.png', { type: 'image/png' }));
    const box = element.getBoundingClientRect();
    element.dispatchEvent(
      new DragEvent('drop', {
        dataTransfer: transfer,
        bubbles: true,
        cancelable: true,
        clientX: box.x + 5,
        clientY: box.y + 5,
      }),
    );
  });
}
