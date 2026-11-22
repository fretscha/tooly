import { describe, expect, it } from 'vitest';
import { readDevice, type DeviceSource } from './readDevice.ts';

const full = (): DeviceSource => ({
  screen: {
    width: 1920,
    height: 1080,
    availWidth: 1920,
    availHeight: 1040,
    colorDepth: 24,
    orientation: { type: 'landscape-primary' },
  },
  window: { innerWidth: 1200, innerHeight: 800, devicePixelRatio: 2 },
  navigator: {
    userAgent: 'Mozilla/5.0 Test',
    language: 'en-US',
    languages: ['en-US', 'de'],
    platform: 'MacIntel',
    vendor: 'Apple Computer, Inc.',
    hardwareConcurrency: 8,
    maxTouchPoints: 0,
    cookieEnabled: true,
    onLine: true,
    deviceMemory: 8,
  },
  timeZone: () => 'Europe/Zurich',
});

const byId = (source: DeviceSource) => Object.fromEntries(readDevice(source).map((row) => [row.id, row.value]));

describe('readDevice', () => {
  it('gives every row in a fixed order', () => {
    expect(readDevice(full())).toEqual([
      { id: 'screen-size', value: '1920 × 1080' },
      { id: 'available-size', value: '1920 × 1040' },
      { id: 'color-depth', value: 24 },
      { id: 'viewport-size', value: '1200 × 800' },
      { id: 'pixel-ratio', value: 2 },
      { id: 'orientation', value: 'landscape-primary' },
      { id: 'user-agent', value: 'Mozilla/5.0 Test' },
      { id: 'language', value: 'en-US' },
      { id: 'languages', value: 'en-US, de' },
      { id: 'platform', value: 'MacIntel' },
      { id: 'vendor', value: 'Apple Computer, Inc.' },
      { id: 'hardware-concurrency', value: 8 },
      { id: 'device-memory', value: 8 },
      { id: 'max-touch-points', value: 0 },
      { id: 'cookies-enabled', value: true },
      { id: 'online', value: true },
      { id: 'time-zone', value: 'Europe/Zurich' },
    ]);
  });

  it('gives null for orientation and memory that the browser does not offer, and keeps the row', () => {
    const source = full();
    delete source.screen.orientation;
    delete source.navigator.deviceMemory;
    const rows = readDevice(source);
    expect(rows).toHaveLength(17);
    expect(byId(source)).toMatchObject({ orientation: null, 'device-memory': null, 'screen-size': '1920 × 1080' });
  });

  it('gives null for a time zone lookup that throws, and still reads the rest', () => {
    const source = full();
    source.timeZone = () => {
      throw new RangeError('no Intl');
    };
    expect(byId(source)).toMatchObject({ 'time-zone': null, language: 'en-US' });
  });

  it('gives null for a value that is missing, empty or not a number, and throws nothing', () => {
    const source = full();
    Object.assign(source.navigator, { languages: undefined, vendor: '', hardwareConcurrency: Number.NaN });
    Object.defineProperty(source.navigator, 'platform', {
      get() {
        throw new Error('blocked');
      },
    });
    Object.assign(source.screen, { width: undefined });
    expect(byId(source)).toMatchObject({
      languages: null,
      vendor: null,
      'hardware-concurrency': null,
      platform: null,
      'screen-size': null,
    });
  });

  it('reads the source afresh on every call', () => {
    const source = full();
    source.window.innerWidth = 640;
    expect(byId(source)['viewport-size']).toBe('640 × 800');
  });
});
