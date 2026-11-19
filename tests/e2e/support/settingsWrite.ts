import type { Page } from '@playwright/test';
import { SETTINGS_DELAY_MS } from '../../../apps/web/src/lib/toolState.ts';

/**
 * The page writes remembered settings to storage SETTINGS_DELAY_MS after the last change. A storage check made earlier
 * would pass even for a field that is wrongly persisted, so every check of storage waits this long first. The margin
 * covers a slow machine; the value follows the web app's constant, so the two cannot drift apart.
 */
export const SETTINGS_SETTLED_MS = SETTINGS_DELAY_MS + 500;

export async function waitForSettingsWrite(page: Page): Promise<void> {
  await page.waitForTimeout(SETTINGS_SETTLED_MS);
}
