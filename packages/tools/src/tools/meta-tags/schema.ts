import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

const text = (max: number) => v.optional(v.pipe(v.string(), v.maxLength(max)), '');

export const generateModeSpec = defineModeSpec({
  id: 'generate',
  title: 'Generate',
  input: v.object({
    title: text(200),
    description: text(500),
    url: text(2_000),
    image: text(2_000),
    imageAlt: text(200),
    siteName: text(100),
    locale: text(20),
    type: v.optional(v.picklist(['website', 'article']), 'website'),
    twitterCard: v.optional(v.picklist(['summary', 'summary_large_image']), 'summary_large_image'),
    twitterSite: text(50),
    twitterCreator: text(50),
  }),
  output: v.object({ text: v.string() }),
  runsOn: 'browser',
  urlFields: [
    'title',
    'description',
    'url',
    'image',
    'imageAlt',
    'siteName',
    'locale',
    'type',
    'twitterCard',
    'twitterSite',
    'twitterCreator',
  ],
  ui: { fields: { description: { widget: 'textarea' } } },
  example: {
    title: 'Example page',
    description: 'A short summary of the page.',
    url: 'https://example.org/page',
    image: 'https://example.org/preview.png',
    imageAlt: 'The preview image',
    siteName: 'Example',
    locale: 'en_US',
    type: 'website',
    twitterCard: 'summary_large_image',
    twitterSite: '@example',
    twitterCreator: '@author',
  },
});

export const metaTagsSpec = defineToolSpec({
  slug: 'meta-tags',
  name: 'Meta tags',
  description:
    'Write the Open Graph and Twitter meta tags of a website or an article from its title, description, address, image and a few more fields. The address and the image must be absolute http or https URLs; every value is escaped, and a line break in a value becomes a space.',
  category: 'web',
  keywords: ['meta', 'meta tags', 'open graph', 'og', 'twitter card', 'seo', 'social', 'preview', 'html head'],
  aliases: [{ slug: 'og-meta-generator', mode: 'generate' }],
  modes: [generateModeSpec],
});
