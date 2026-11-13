import { registry } from '@tooly/tools';
import { outputText } from '../drivers.ts';
import { expect, test } from '../fixtures.ts';
import { driverFor } from '../formDriver.ts';

// Server-side tools are only reachable where the server has them switched on (the root project).
const serverToolsOn = (site: string): boolean => site === 'root';

test.describe('every registry tool', () => {
  // Tools without their own UI use the generic form driver; one with a custom UI needs an entry in drivers.ts.
  test('has a driver', () => {
    const missing = registry.tools.filter((tool) => driverFor(tool) === undefined).map((tool) => tool.slug);
    expect(missing, 'tools with a custom UI but no end-to-end driver in drivers.ts').toEqual([]);
  });

  for (const tool of registry.tools) {
    const serverOnly = tool.modes.every((mode) => mode.runsOn === 'server');

    test(`${tool.slug}: page loads and mounts`, async ({ page, site }) => {
      const available = !serverOnly || serverToolsOn(site.kind);
      await site.gotoTool(tool.slug, {}, { mounted: available });
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expect(page.locator('#tool-root')).toHaveCount(1);
      if (available) {
        await expect(page.locator('#tool-root')).not.toBeEmpty();
        await expect(page.locator('#tool-root [data-tool-ui]')).toBeVisible();
        // Locale-independent check that the UI is not showing a load error.
        await expect(page.locator('#tool-root .alert-error')).toHaveCount(0);
      } else {
        await expect(page.locator('[data-notice="server-off"]')).toBeVisible();
      }
    });

    for (const mode of tool.modes) {
      test(`${tool.slug}/${mode.id}: the example produces output`, async ({ page, site, relax }) => {
        if (mode.runsOn === 'server') relax.nonGetRequests('server-side modes are POSTed to /internal/tools/...');
        test.skip(mode.runsOn === 'server' && !serverToolsOn(site.kind), 'server-side modes need SERVER_TOOLS');
        const driver = driverFor(tool);
        expect(driver, `driver for ${tool.slug}`).toBeDefined();
        await site.gotoTool(tool.slug, { mode: mode.id });
        const output = await driver?.({ page, mode, example: mode.example as Record<string, unknown> });
        if (!output) return;
        await expect.poll(async () => (await outputText(output.first())).trim(), { timeout: 15_000 }).not.toBe('');
      });
    }
  }

  test('the API example section matches the API setting', async ({ page, site }) => {
    await site.gotoTool('codec');
    await expect(page.getByText('Use via API')).toHaveCount(site.kind === 'root' ? 1 : 0);
  });
});
