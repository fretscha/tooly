import type { Locale } from './locale.ts';

export interface ReferenceEntry {
  id: string;
  section: string;
  /** Shown in monospace and copied by the button next to it; never translated. */
  term: string;
  /** English fallback, shown when the tool's message map has no message for the id. */
  meaning: string;
}

/** A compiled Paraglide message without parameters. */
export type ReferenceMessage = (inputs?: Record<string, never>, options?: { locale?: Locale }) => string;
