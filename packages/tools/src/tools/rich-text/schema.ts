import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

export const editModeSpec = defineModeSpec({
  id: 'edit',
  title: 'Rich-text editor',
  input: v.object({}),
  output: v.object({}),
  runsOn: 'browser',
  // The page is an editor and shows the HTML of what is written in it; there is no input to send, so a request would
  // have nothing to compute.
  api: false,
  example: {},
});

export const richTextSpec = defineToolSpec({
  slug: 'rich-text',
  name: 'Rich-text editor',
  description: 'Write formatted text with headings, lists and quotes, and see the HTML it produces.',
  category: 'web',
  keywords: ['rich text', 'wysiwyg', 'editor', 'html', 'formatting', 'heading', 'list'],
  aliases: [{ slug: 'html-wysiwyg-editor', mode: 'edit' }],
  modes: [editModeSpec],
});
