import slugifyText from '@sindresorhus/slugify';

export function slugify(input: { text: string; separator: 'hyphen' | 'underscore'; lowercase: boolean }): string {
  return slugifyText(input.text, { separator: input.separator === 'hyphen' ? '-' : '_', lowercase: input.lowercase });
}
