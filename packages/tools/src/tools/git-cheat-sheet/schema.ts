import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// A copy of GitSection in core, in the order the sheet shows them: a schema imports no core values.
export const GIT_SECTION_IDS = [
  'setup',
  'start',
  'changes',
  'branches',
  'merge',
  'remote',
  'inspect',
  'undo',
  'stash',
  'tags',
] as const;

export const listModeSpec = defineModeSpec({
  id: 'list',
  title: 'List',
  input: v.object({}),
  output: v.object({
    entries: v.array(
      v.object({
        id: v.string(),
        section: v.picklist(GIT_SECTION_IDS),
        command: v.string(),
        description: v.string(),
      }),
    ),
  }),
  runsOn: 'browser',
  example: {},
});

export const gitCheatSheetSpec = defineToolSpec({
  slug: 'git-cheat-sheet',
  name: 'Git cheat sheet',
  description:
    'The everyday git commands in ten sections, from setup and branches to undoing work and tags, each with a short description. Every command works with git 2.40 or later.',
  category: 'devops',
  keywords: ['git', 'cheat sheet', 'commands', 'commit', 'branch', 'merge', 'rebase', 'stash', 'reference'],
  aliases: [{ slug: 'git-memo', mode: 'list' }],
  modes: [listModeSpec],
});
