<script lang="ts">
  import { cheatSheetModeSpec, REGEX_FLAG_IDS, regexSpec } from '@tooly/tools/specs/regex';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import ReferenceSheet from '../../components/ReferenceSheet.svelte';
  import type { ReferenceEntry } from '../../lib/referenceSheet.ts';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { errorText } from '../../lib/errorText.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { createToolSession } from '../../lib/toolSession.svelte.ts';
  import type { ToolUiProps } from '../types.ts';
  import { SHEET_MEANINGS, SHEET_SECTIONS } from './meanings.ts';
  import TestView from './TestView.svelte';

  let { tool, initialMode, initialParams }: ToolUiProps = $props();
  const { locale } = getToolEnv();
  // The session reads the URL and storage once, when the UI mounts.
  // svelte-ignore state_referenced_locally
  const session = createToolSession(regexSpec, initialMode, initialParams);

  const start = session.initial('test')['flags'];
  // Kept here, not in the views, so the tabs do not lose what was typed.
  let pattern = $state('');
  let text = $state('');
  let flags = $state<string[]>(
    Array.isArray(start) ? REGEX_FLAG_IDS.filter((flag) => (start as unknown[]).includes(flag)) : [],
  );
  // Kept here too, so switching tabs does not ask the worker for the same sheet again.
  let entries = $state.raw<ReferenceEntry[] | undefined>();
  let failed = $state<string | undefined>();
  let requested = false;

  async function loadSheet(): Promise<void> {
    failed = undefined;
    const result = await runMode(regexSpec, cheatSheetModeSpec, {});
    if (result.ok) {
      const rows = (
        result.output as { entries: Array<{ id: string; section: string; syntax: string; meaning: string }> }
      ).entries;
      entries = rows.map(({ id, section, syntax, meaning }) => ({ id, section, term: syntax, meaning }));
    } else {
      failed = errorText(result, locale);
      // Opening the tab again tries again, as it did before the sheet moved to the shared component.
      requested = false;
    }
  }

  $effect(() => {
    if (session.mode !== 'cheat-sheet' || requested) return;
    requested = true;
    void loadSheet();
  });

  // Only the flags are urlFields and persistFields: the pattern and the text may be long or private.
  $effect(() => {
    session.sync(session.mode === 'test' ? { flags } : {});
  });

  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame
  slug="regex"
  {modes}
  mode={session.mode}
  onmodechange={(id: string) => {
    session.mode = id;
  }}
>
  {#if session.mode === 'cheat-sheet'}
    <ReferenceSheet
      {entries}
      {failed}
      meanings={SHEET_MEANINGS}
      sectionLabel={SHEET_SECTIONS}
      idPrefix="regex-sheet"
      loadingLabel={m.tool_regex_sheet_loading({}, { locale })}
    />
    <ApiExample toolSlug="regex" mode={cheatSheetModeSpec} />
  {:else}
    <TestView bind:pattern bind:text bind:flags />
  {/if}
</ToolFrame>
