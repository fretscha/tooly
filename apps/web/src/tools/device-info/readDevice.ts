export interface DeviceSource {
  screen: Pick<Screen, 'width' | 'height' | 'availWidth' | 'availHeight' | 'colorDepth'> & {
    orientation?: { type: string };
  };
  window: { innerWidth: number; innerHeight: number; devicePixelRatio: number };
  navigator: Pick<
    Navigator,
    | 'userAgent'
    | 'language'
    | 'languages'
    | 'platform'
    | 'vendor'
    | 'hardwareConcurrency'
    | 'maxTouchPoints'
    | 'cookieEnabled'
    | 'onLine'
  > & { deviceMemory?: number };
  timeZone: () => string;
}

export type DeviceValue = string | number | boolean | null;

// A browser may lack a property, return something of another type, or throw on a read (privacy modes and extensions
// do); each row is read on its own, so one refusal costs one dash and not the page.
function read(get: () => unknown): DeviceValue {
  try {
    const value = get();
    if (typeof value === 'string') return value === '' ? null : value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'boolean') return value;
  } catch {
    // The row stays a dash.
  }
  return null;
}

function size(width: () => unknown, height: () => unknown): DeviceValue {
  const w = read(width);
  const h = read(height);
  return typeof w === 'number' && typeof h === 'number' ? `${String(w)} × ${String(h)}` : null;
}

function list(get: () => unknown): DeviceValue {
  try {
    const value = get();
    if (!Array.isArray(value) || value.length === 0) return null;
    return value.filter((entry): entry is string => typeof entry === 'string').join(', ') || null;
  } catch {
    return null;
  }
}

/** Rows in a fixed order; a value the browser does not offer is `null` (shown as a dash). */
export function readDevice(source: DeviceSource): Array<{ id: string; value: DeviceValue }> {
  const { screen, window, navigator } = source;
  return [
    {
      id: 'screen-size',
      value: size(
        () => screen.width,
        () => screen.height,
      ),
    },
    {
      id: 'available-size',
      value: size(
        () => screen.availWidth,
        () => screen.availHeight,
      ),
    },
    { id: 'color-depth', value: read(() => screen.colorDepth) },
    {
      id: 'viewport-size',
      value: size(
        () => window.innerWidth,
        () => window.innerHeight,
      ),
    },
    { id: 'pixel-ratio', value: read(() => window.devicePixelRatio) },
    { id: 'orientation', value: read(() => screen.orientation?.type) },
    { id: 'user-agent', value: read(() => navigator.userAgent) },
    { id: 'language', value: read(() => navigator.language) },
    { id: 'languages', value: list(() => navigator.languages) },
    { id: 'platform', value: read(() => navigator.platform) },
    { id: 'vendor', value: read(() => navigator.vendor) },
    { id: 'hardware-concurrency', value: read(() => navigator.hardwareConcurrency) },
    { id: 'device-memory', value: read(() => navigator.deviceMemory) },
    { id: 'max-touch-points', value: read(() => navigator.maxTouchPoints) },
    { id: 'cookies-enabled', value: read(() => navigator.cookieEnabled) },
    { id: 'online', value: read(() => navigator.onLine) },
    { id: 'time-zone', value: read(() => source.timeZone()) },
  ];
}
