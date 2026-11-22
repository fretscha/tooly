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
