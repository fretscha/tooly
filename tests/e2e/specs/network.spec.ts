import { registry } from '@tooly/tools';
import { outputText } from '../drivers.ts';
import { expect, test } from '../fixtures.ts';
import { driverFor } from '../formDriver.ts';

test.describe('browser-side tools stay on this origin', () => {
  for (const tool of registry.tools) {
    for (const mode of tool.modes) {
      if (mode.runsOn !== 'browser') continue;
      test(`${tool.slug}/${mode.id}: only same-origin GETs`, async ({ page, site, requests }) => {
        await site.gotoTool(tool.slug, { mode: mode.id });
        const output = await driverFor(tool)?.({ page, mode, example: mode.example as Record<string, unknown> });
        expect(output, `driver for ${tool.slug}`).toBeDefined();
        await expect.poll(async () => (await outputText((output ?? page.locator('body')).first())).trim()).not.toBe('');

        const all = requests();
        expect(all.length).toBeGreaterThan(0);
        expect(all.filter((request) => request.method !== 'GET').map((r) => `${r.method} ${r.url}`)).toEqual([]);
        expect(all.filter((request) => request.origin !== new URL(page.url()).origin).map((r) => r.url)).toEqual([]);
        const reserved = all.filter((request) =>
          /^\/(api|internal)(\/|$)/.test(request.pathname.slice(site.basePath.length)),
        );
        expect(reserved.map((r) => r.url)).toEqual([]);
      });
    }
  }
});

// The loop above only tests what the registry holds; this names the batch, so a tool that leaves the registry or whose
// modes stop running in the browser fails here instead of silently dropping out of the network check.
const TOOLS_2D = [
  'date-time',
  'cron',
  'eta',
  'stopwatch',
  'units',
  'base',
  'roman',
  'math',
  'iban',
  'email-normalize',
  'phone',
];

test.describe('every Milestone 2D mode is in the network check', () => {
  test('each of the eleven tools has browser modes, and a driver that runs the example', () => {
    for (const slug of TOOLS_2D) {
      const tool = registry.getTool(slug);
      expect(tool, `${slug} is registered`).toBeDefined();
      const modes = (tool?.modes ?? []).filter((mode) => mode.runsOn === 'browser');
      expect(modes.length, `${slug} has modes that run in the browser`).toBe(tool?.modes.length);
      expect(driverFor({ slug }), `driver for ${slug}`).toBeDefined();
    }
  });
});

const TOOLS_2E = [
  'url',
  'user-agent',
  'meta-tags',
  'http-status',
  'mime',
  'keycode',
  'device-info',
  'safelink',
  'basic-auth',
  'markdown',
  'rich-text',
  'qr',
  'color',
  'svg-placeholder',
  'emoji',
  'camera',
  'containers',
  'chmod',
  'git-cheat-sheet',
  'benchmark',
];
// The six browser-only tools run through the loop above like the others; the key code, device, camera, emoji,
// benchmark and editor pages also have tests of their own, which assert that nothing is stored or put in the URL.
const BROWSER_ONLY_2E = ['keycode', 'device-info', 'rich-text', 'emoji', 'camera', 'benchmark'];

test.describe('every Milestone 2E mode is in the network check', () => {
  test('each of the twenty tools runs in the browser, and the six browser-only ones have no API', () => {
    expect(TOOLS_2E).toHaveLength(20);
    for (const slug of TOOLS_2E) {
      const tool = registry.getTool(slug);
      expect(tool, `${slug} is registered`).toBeDefined();
      const modes = tool?.modes ?? [];
      expect(modes.length, `${slug} has modes`).toBeGreaterThan(0);
      for (const mode of modes) {
        expect(mode.runsOn, `${slug}/${mode.id} runs in the browser`).toBe('browser');
        expect(mode.api === false, `${slug}/${mode.id} has no API`).toBe(BROWSER_ONLY_2E.includes(slug));
      }
    }
  });
});

test.describe('the Milestone 2F tool is in the network check', () => {
  test('pdf-signature runs its one mode in the browser, through the form driver that uploads the example', () => {
    const tool = registry.getTool('pdf-signature');
    expect(tool?.modes.map((mode) => [mode.id, mode.runsOn])).toEqual([['check', 'browser']]);
    expect(driverFor({ slug: 'pdf-signature' })).toBeDefined();
  });
});

test.describe('the stopwatch in the network check', () => {
  test('its driver starts the timer: the time it holds is not zero', async ({ page, site }) => {
    const mode = registry.getTool('stopwatch')?.modes[0];
    expect(mode, 'stopwatch has a mode').toBeDefined();
    await site.gotoTool('stopwatch');
    const timer = await driverFor({ slug: 'stopwatch' })?.({
      page,
      mode: mode as NonNullable<typeof mode>,
      example: {},
    });
    expect(timer, 'driver for stopwatch').toBeDefined();
    const held = await outputText((timer ?? page.locator('body')).first());
    expect(held.trim()).not.toBe('00:00.000');
    // Stopped: the time no longer moves. Two animation frames pass first, so a loop that still ran would have drawn.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              resolve();
            });
          });
        }),
    );
    expect(await outputText((timer ?? page.locator('body')).first())).toBe(held);
  });
});

test.describe('the key code and device pages in the network check', () => {
  for (const slug of ['keycode', 'device-info']) {
    test(`${slug}: the driver reads the page, and nothing leaves it or lands in the URL or in storage`, async ({
      page,
      site,
      requests,
    }) => {
      const mode = registry.getTool(slug)?.modes[0];
      expect(mode?.runsOn, `${slug} runs in the browser`).toBe('browser');
      expect(mode?.api, `${slug} has no API`).toBe(false);
      await site.gotoTool(slug);
      const before = new URL(page.url()).search;
      const output = await driverFor({ slug })?.({
        page,
        mode: mode as NonNullable<typeof mode>,
        example: {},
      });
      expect(output, `driver for ${slug}`).toBeDefined();
      await expect.poll(async () => (await outputText((output ?? page.locator('body')).first())).trim()).not.toBe('');
      if (slug === 'device-info') {
        // The real browser answers for itself: the user agent row is the one the page reads from `navigator`.
        const agent = await page.evaluate(() => navigator.userAgent);
        expect(await outputText((output ?? page.locator('body')).first())).toContain(agent);
      }

      expect(new URL(page.url()).search).toBe(before);
      expect(new URL(page.url()).hash).toBe('');
      expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
      const origin = new URL(page.url()).origin;
      expect(requests().filter((request) => request.origin !== origin || request.method !== 'GET')).toEqual([]);
    });
  }
});

test.describe('the camera recorder', () => {
  test('opening it asks for no camera, requests nothing from another origin and stores nothing', async ({
    page,
    site,
    requests,
  }) => {
    const mode = registry.getTool('camera')?.modes[0];
    expect(mode?.runsOn, 'camera runs in the browser').toBe('browser');
    expect(mode?.api, 'camera has no API').toBe(false);
    // Counts every call that could open a permission prompt or read the device list.
    await page.addInitScript(() => {
      const calls: string[] = [];
      Object.assign(window, { __mediaRequests: calls });
      const devices = navigator.mediaDevices as MediaDevices | undefined;
      if (!devices) return;
      const getUserMedia = devices.getUserMedia.bind(devices);
      const enumerateDevices = devices.enumerateDevices.bind(devices);
      devices.getUserMedia = (constraints) => {
        calls.push('getUserMedia');
        return getUserMedia(constraints);
      };
      devices.enumerateDevices = () => {
        calls.push('enumerateDevices');
        return enumerateDevices();
      };
    });
    await site.gotoTool('camera');
    const output = await driverFor({ slug: 'camera' })?.({ page, mode: mode as NonNullable<typeof mode>, example: {} });
    expect(output, 'driver for camera').toBeDefined();
    await expect(page.getByLabel('Camera preview', { exact: true })).toBeHidden();

    expect(await page.evaluate(() => (window as unknown as { __mediaRequests: string[] }).__mediaRequests)).toEqual([]);
    expect(new URL(page.url()).search).toBe('');
    expect(new URL(page.url()).hash).toBe('');
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
    expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
    const origin = new URL(page.url()).origin;
    expect(requests().filter((request) => request.origin !== origin || request.method !== 'GET')).toEqual([]);
  });
});

test.describe('the emoji picker', () => {
  test('loads its data from this origin only, copies the emoji, and stores nothing or puts nothing in the URL', async ({
    page,
    site,
    requests,
  }) => {
    const mode = registry.getTool('emoji')?.modes[0];
    expect(mode?.runsOn, 'emoji runs in the browser').toBe('browser');
    expect(mode?.api, 'emoji has no API').toBe(false);
    await site.gotoTool('emoji');
    const before = new URL(page.url()).search;
    const output = await driverFor({ slug: 'emoji' })?.({ page, mode: mode as NonNullable<typeof mode>, example: {} });
    expect(output, 'driver for emoji').toBeDefined();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('🚀');
    // The data chunk was fetched by this page, from this origin.
    expect(requests().some((request) => /\/data-by-group[.-][\w-]+\.js$/.test(request.url))).toBe(true);

    expect(new URL(page.url()).search).toBe(before);
    expect(new URL(page.url()).hash).toBe('');
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
    expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
    const origin = new URL(page.url()).origin;
    expect(requests().filter((request) => request.origin !== origin || request.method !== 'GET')).toEqual([]);
  });

  test('the German page shows the German group names and says the names are English', async ({ page, site }) => {
    await site.gotoTool('emoji', {}, { locale: 'de' });
    await expect(page.getByRole('heading', { level: 2, name: 'Smileys & Emotionen' })).toBeVisible();
    await expect(page.locator('#tool-root').getByRole('heading', { level: 2 })).toHaveCount(9);
    await expect(page.getByText('Die Namen der Emoji sind englisch.')).toBeVisible();
  });
});

test.describe('the benchmark builder', () => {
  test('builds its table on the page, and stores nothing or puts nothing in the URL', async ({
    page,
    site,
    requests,
  }) => {
    const mode = registry.getTool('benchmark')?.modes[0];
    expect(mode?.runsOn, 'benchmark runs in the browser').toBe('browser');
    expect(mode?.api, 'benchmark has no API').toBe(false);
    await site.gotoTool('benchmark');
    const before = new URL(page.url()).search;
    const output = await driverFor({ slug: 'benchmark' })?.({
      page,
      mode: mode as NonNullable<typeof mode>,
      example: {},
    });
    expect(output, 'driver for benchmark').toBeDefined();
    await page.getByRole('button', { name: 'Add suite' }).click();
    await expect(page.getByLabel('Suite name', { exact: true }).nth(2)).toBeFocused();
    await expect(page.getByLabel('Markdown table', { exact: true })).toHaveValue(
      /\| 1 \| fast \| 3 \| 12 \| 4 \| 1x \|/,
    );

    expect(new URL(page.url()).search).toBe(before);
    expect(new URL(page.url()).hash).toBe('');
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
    expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
    const origin = new URL(page.url()).origin;
    expect(requests().filter((request) => request.origin !== origin || request.method !== 'GET')).toEqual([]);
  });

  test('the German page says that the export headings stay English', async ({ page, site }) => {
    await site.gotoTool('benchmark', {}, { locale: 'de' });
    await expect(
      page.getByText('Die Überschriften der Exporte bleiben englisch, weil sie in READMEs eingefügt werden.'),
    ).toBeVisible();
    await expect(page.getByLabel('Name der Messreihe', { exact: true })).toHaveCount(2);
  });
});

test.describe('MAC vendor table', () => {
  test('a lookup loads the table from this origin and nothing else', async ({ page, site, requests }) => {
    const mode = registry.getTool('mac')?.modes.find((entry) => entry.id === 'lookup');
    expect(mode, 'mac/lookup is registered').toBeDefined();
    await site.gotoTool('mac', { mode: 'lookup' });
    const output = await driverFor({ slug: 'mac' })?.({
      page,
      mode: mode as NonNullable<typeof mode>,
      example: (mode?.example ?? {}) as Record<string, unknown>,
    });
    expect(output, 'driver for mac/lookup').toBeDefined();
    // The example's prefix (00:00:0C) is in the table: the answer names its vendor, not just anything.
    await expect
      .poll(async () => await outputText((output ?? page.locator('body')).first()))
      .toContain('Cisco Systems, Inc');

    // The table is a lazy chunk (about 550 KiB gzip) that only a lookup downloads; the monitor also fails the test on a
    // blocked request or a CSP report.
    const origin = new URL(page.url()).origin;
    expect(requests().filter((request) => request.origin !== origin || request.method !== 'GET')).toEqual([]);
    expect(requests().some((request) => /\/_astro\/oui\.generated-[\w-]+\.js$/.test(request.pathname))).toBe(true);
  });
});

test.describe('ASCII art fonts', () => {
  test('drawing with a second font loads it from this origin and nothing else', async ({ page, site, requests }) => {
    await site.gotoTool('ascii-art', { mode: 'draw', font: 'standard' });
    const text = page.getByLabel('Text', { exact: true });
    const output = page.getByLabel('ASCII art', { exact: true });
    await text.fill('Hi');
    await expect.poll(async () => (await outputText(output)).trim()).not.toBe('');
    const first = await outputText(output);

    await page.getByLabel('Font', { exact: true }).selectOption('doom');
    await expect.poll(async () => await outputText(output)).not.toBe(first);

    // The font chunk came from the same origin; the monitor also fails the test on a blocked request or a CSP report.
    const origin = new URL(page.url()).origin;
    expect(requests().filter((request) => request.origin !== origin || request.method !== 'GET')).toEqual([]);
    expect(requests().some((request) => /\/_astro\/Doom-[\w-]+\.js$/.test(request.pathname))).toBe(true);
  });

  test.describe('at 375 px', () => {
    test.use({ viewport: { width: 375, height: 700 } });

    test('wide art scrolls inside its pane, not the page', async ({ page, site }) => {
      await site.gotoTool('ascii-art', { mode: 'draw', font: 'big', width: '200' });
      await page.getByLabel('Text', { exact: true }).fill('Wide banner text');
      const output = page.getByLabel('ASCII art', { exact: true });
      await expect.poll(async () => (await outputText(output)).trim()).not.toBe('');
      // Art is unreadable when wrapped, so this tool's pane starts with wrapping off: the pane itself scrolls.
      await expect(page.getByRole('button', { name: 'Wrap lines' })).toHaveAttribute('aria-pressed', 'false');
      await expect(output).toHaveAttribute('wrap', 'off');
      const pane = await output.evaluate((element) => ({ scroll: element.scrollWidth, client: element.clientWidth }));
      expect(pane.scroll, 'the art is wider than its pane').toBeGreaterThan(pane.client);
      const { scrollWidth, innerWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(scrollWidth, 'document scroll width').toBeLessThanOrEqual(innerWidth);
    });
  });
});

test.describe('server tools switched off', () => {
  test.skip(({ site }) => site.kind !== 'subpath', 'SERVER_TOOLS is only off in the subpath project');

  test('the DNS tool is absent from the home page', async ({ page, site }) => {
    await site.gotoHome();
    await expect(page.getByRole('link', { name: /DNS lookup/ })).toHaveCount(0);
    await expect(page.locator('main [data-tool-entry][data-slug="dns-lookup"]')).toBeHidden();
    // The category stays, because the IP tool runs in the browser and is not switched off with the server tools.
    await expect(page.locator('#category-network')).toBeVisible();
    await expect(page.locator('main [data-tool-entry][data-slug="ip"]')).toBeVisible();
  });

  test('a search for "dns" does not offer the DNS tool', async ({ page, site }) => {
    await site.gotoHome();
    const search = page.getByRole('combobox', { name: 'Search tools' });
    await search.fill('dns');
    // The list opens once the index is loaded; the fuzzy search may still suggest unrelated tools.
    await expect(search).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('option', { name: /DNS/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /DNS lookup/ })).toHaveCount(0);
  });

  test('the DNS page shows the disabled notice and no form', async ({ page, site }) => {
    await site.gotoTool('dns-lookup', {}, { mounted: false });
    await expect(page.locator('[data-notice="server-off"]')).toBeVisible();
    await expect(page.locator('[data-notice="disabled"]')).toBeHidden();
    await expect(page.getByRole('textbox', { name: 'Host name' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Look up' })).toHaveCount(0);
  });
});

test.describe('milestone 2B tools with server tools switched off', () => {
  test.skip(({ site }) => site.kind !== 'subpath', 'SERVER_TOOLS is only off in the subpath project');

  const CRYPTO_2B = ['hash', 'token', 'password-hash', 'key-pair', 'encrypt', 'bip39', 'otp', 'password-strength'];
  for (const slug of CRYPTO_2B) {
    test(`${slug} runs without a single request to the tool API`, async ({ page, site, requests }) => {
      const tool = registry.getTool(slug);
      expect(tool, `${slug} is registered`).toBeDefined();
      for (const mode of tool?.modes ?? []) {
        await site.gotoTool(slug, { mode: mode.id });
        const output = await driverFor({ slug })?.({
          page,
          mode,
          example: mode.example as Record<string, unknown>,
        });
        expect(output, `driver for ${slug}/${mode.id}`).toBeDefined();
        await expect
          .poll(async () => (await outputText((output ?? page.locator('body')).first())).trim(), { timeout: 30_000 })
          .not.toBe('');
      }
      const toolApi = requests().filter(
        (request) =>
          request.method !== 'GET' || /^\/(api|internal)(\/|$)/.test(request.pathname.slice(site.basePath.length)),
      );
      expect(toolApi.map((r) => `${r.method} ${r.url}`)).toEqual([]);
    });
  }
});

test.describe('server tools switched on', () => {
  test.skip(({ site }) => site.kind !== 'root', 'SERVER_TOOLS is on in the root project');

  test('the DNS tool is listed and found by search', async ({ page, site }) => {
    await site.gotoHome();
    await expect(page.locator('main [data-tool-entry][data-slug="dns-lookup"]')).toBeVisible();
    await page.getByRole('combobox', { name: 'Search tools' }).fill('dns');
    await expect(page.getByRole('option').first()).toContainText('DNS lookup');
  });
});
