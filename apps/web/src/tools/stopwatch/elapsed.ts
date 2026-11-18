const MS_PER_SECOND = 1_000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;

const pad = (value: number, width: number): string => String(value).padStart(width, '0');

/** `MM:SS.mmm`, and `H:MM:SS.mmm` from one hour on; negative or non-finite input counts as 0. */
export function formatElapsed(milliseconds: number): string {
  const total = Number.isFinite(milliseconds) && milliseconds > 0 ? Math.floor(milliseconds) : 0;
  const hours = Math.floor(total / MS_PER_HOUR);
  const minutes = Math.floor((total % MS_PER_HOUR) / MS_PER_MINUTE);
  const seconds = Math.floor((total % MS_PER_MINUTE) / MS_PER_SECOND);
  const rest = `${pad(seconds, 2)}.${pad(total % MS_PER_SECOND, 3)}`;
  return hours > 0 ? `${String(hours)}:${pad(minutes, 2)}:${rest}` : `${pad(minutes, 2)}:${rest}`;
}
