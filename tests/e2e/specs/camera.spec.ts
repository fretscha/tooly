import { expect, test, type Page } from '../fixtures.ts';

// Runs only in the "camera" and "camera-denied" projects, whose browser has Chromium's fake camera
// (playwright.config.ts); the first answers the permission request with "allow", the second with "deny". The headless
// shell honours both flags for video; a request that includes the microphone never settles there, so "Record sound"
// stays off in these tests and the microphone path is covered by the unit tests.

const refuses = (args: readonly string[] | undefined): boolean =>
  args?.includes('--use-fake-ui-for-media-stream=deny') ?? false;

declare global {
  interface Window {
    __streams?: MediaStream[];
    __mediaCalls?: number;
  }
}

/** Keeps every stream the page obtains, so the test can check that each of its tracks was stopped. */
async function watchStreams(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__streams = [];
    window.__mediaCalls = 0;
    const devices = navigator.mediaDevices as MediaDevices | undefined;
    if (!devices) return;
    const original = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (constraints) => {
      window.__mediaCalls = (window.__mediaCalls ?? 0) + 1;
      const stream = await original(constraints);
      window.__streams?.push(stream);
      return stream;
    };
  });
}

const trackStates = (page: Page) =>
  page.evaluate(() =>
    (window.__streams ?? []).flatMap((stream) => stream.getTracks().map((track) => track.readyState)),
  );

const sameOriginGets = (page: Page, all: Array<{ origin: string; method: string; url: string }>) => {
  const origin = new URL(page.url()).origin;
  return all.filter((request) => request.origin !== origin || request.method !== 'GET').map((r) => r.url);
};

test.describe('camera recorder with a fake camera', () => {
  test.skip(({ launchOptions }) => refuses(launchOptions.args), 'runs in the camera project');
  test('films, takes a photo, records a clip, plays it back, saves both and lets go of the camera', async ({
    page,
    site,
    requests,
  }) => {
    await watchStreams(page);
    await site.gotoTool('camera');
    const status = page.getByTestId('camera-status');
    await page.getByRole('button', { name: 'Start camera', exact: true }).click();
    await expect(status).toHaveText('Camera started.');
    const preview = page.getByLabel('Camera preview', { exact: true });
    await expect.poll(() => preview.evaluate((video: HTMLVideoElement) => video.videoWidth)).toBeGreaterThan(0);
    await expect(page.getByLabel('Camera', { exact: true })).toHaveCount(1);

    await page.getByRole('button', { name: 'Take photo', exact: true }).click();
    const photo = page.getByRole('img', { name: 'The photo just taken', exact: true });
    await expect(photo).toHaveAttribute('src', /^blob:/);
    await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    const photoDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download photo', exact: true }).click();
    expect((await photoDownload).suggestedFilename()).toBe('photo.png');

    const record = page.getByRole('button', { name: 'Record', exact: true });
    await record.click();
    await expect(record).toHaveAttribute('aria-pressed', 'true');
    await expect(status).toHaveText('Recording started.');
    // About a second of film: the recorder hands over its data in one-second slices.
    await page.waitForTimeout(1_200);
    await record.click();
    await expect(record).toHaveAttribute('aria-pressed', 'false');
    await expect(status).toHaveText('Recording stopped. The clip is ready to play and save.');
    const clip = page.getByLabel('The recorded clip', { exact: true });
    await expect(clip).toHaveAttribute('src', /^blob:/);
    // Metadata loaded from the blob: URL, which only `media-src 'self' blob:` allows.
    await expect.poll(() => clip.evaluate((video: HTMLVideoElement) => video.readyState)).toBeGreaterThanOrEqual(1);
    expect(await clip.evaluate((video: HTMLVideoElement) => video.error)).toBeNull();

    await page.getByRole('button', { name: 'Stop camera', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Start camera', exact: true })).toBeFocused();
    await expect(status).toHaveText('Camera stopped.');
    const states = await trackStates(page);
    expect(states.length).toBeGreaterThan(0);
    expect(states.every((state) => state === 'ended')).toBe(true);
    expect(await preview.evaluate((video: HTMLVideoElement) => video.srcObject)).toBeNull();

    // The camera is off, the clip and the photo stay: loading the clip again works, so its blob: URL is still live.
    await clip.evaluate((video: HTMLVideoElement) => {
      video.load();
    });
    await expect.poll(() => clip.evaluate((video: HTMLVideoElement) => video.readyState)).toBeGreaterThanOrEqual(1);
    expect(await clip.evaluate((video: HTMLVideoElement) => video.error)).toBeNull();
    await expect(photo).toBeVisible();
    const clipDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download clip', exact: true }).click();
    expect((await clipDownload).suggestedFilename()).toBe('clip.webm');

    expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
    expect(sameOriginGets(page, requests())).toEqual([]);
    expect(new URL(page.url()).search).toBe('');
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  });

  test('leaving the page while recording stops every track without an error', async ({ page, site }) => {
    await watchStreams(page);
    await site.gotoTool('camera');
    await page.getByRole('button', { name: 'Start camera', exact: true }).click();
    const record = page.getByRole('button', { name: 'Record', exact: true });
    await record.click();
    await expect(record).toHaveAttribute('aria-pressed', 'true');
    // What the browser sends when the tab closes or navigates; the page must let go of the camera there.
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await expect.poll(() => trackStates(page)).toEqual(['ended']);
    await expect(page.getByRole('button', { name: 'Start camera', exact: true })).toBeEnabled();
    // A real close while recording: the shared fixture fails the test on any page error or console error.
    await page.getByRole('button', { name: 'Start camera', exact: true }).click();
    await page.getByRole('button', { name: 'Record', exact: true }).click();
    await expect(record).toHaveAttribute('aria-pressed', 'true');
    await page.close();
  });

  test('without a secure context the page says that HTTPS or localhost is needed', async ({ page, site }) => {
    // What a plain-HTTP page sees: the browser offers no navigator.mediaDevices at all.
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'mediaDevices', { get: () => undefined, configurable: true });
    });
    await site.gotoTool('camera');
    await expect(page.getByRole('button', { name: 'Start camera', exact: true })).toBeDisabled();
    await expect(
      page.getByText('The camera can only be used on a secure page: open this site over HTTPS or on localhost.'),
    ).toBeVisible();
  });
});

test.describe('camera recorder with the permission refused', () => {
  test.skip(({ launchOptions }) => !refuses(launchOptions.args), 'runs in the camera-denied project');

  test('shows the refusal, keeps no stream and raises no error', async ({ page, site, requests }) => {
    await watchStreams(page);
    await site.gotoTool('camera');
    await page.getByRole('button', { name: 'Start camera', exact: true }).click();
    await expect(page.getByTestId('camera-status')).toHaveText(
      "Access to the camera was refused. Allow it in the browser's site settings, then press Start camera again.",
    );
    await expect(page.getByRole('button', { name: 'Start camera', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Record', exact: true })).toBeDisabled();
    expect(await page.evaluate(() => [window.__mediaCalls, window.__streams?.length])).toEqual([1, 0]);
    expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
    expect(sameOriginGets(page, requests())).toEqual([]);
  });
});
