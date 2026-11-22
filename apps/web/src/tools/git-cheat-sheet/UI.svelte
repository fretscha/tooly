<script lang="ts">
  import { gitCheatSheetSpec as spec, listModeSpec } from '@tooly/tools/specs/git-cheat-sheet';
  import { onMount } from 'svelte';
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
  import { GIT_MEANINGS, GIT_SECTIONS } from './meanings.ts';

  let { tool, initialMode, initialParams }: ToolUiProps = $props();
  const { locale } = getToolEnv();
  // The session reads the URL and storage once, when the UI mounts.
  // svelte-ignore state_referenced_locally
  const session = createToolSession(spec, initialMode, initialParams);

  let entries = $state.raw<ReferenceEntry[] | undefined>();
  let failed = $state<string | undefined>();

  onMount(async () => {
    const result = await runMode(spec, listModeSpec, {});
    if (result.ok) {
      const rows = (
        result.output as { entries: Array<{ id: string; section: string; command: string; description: string }> }
      ).entries;
      entries = rows.map(({ id, section, command, description }) => ({
        id,
        section,
        term: command,
        meaning: description,
      }));
    } else failed = errorText(result, locale);
  });

  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame
  slug="git-cheat-sheet"
  {modes}
  mode={session.mode}
  onmodechange={(id: string) => {
    session.mode = id;
  }}
>
  <ReferenceSheet
    {entries}
    {failed}
    meanings={GIT_MEANINGS}
    sectionLabel={GIT_SECTIONS}
    idPrefix="git-sheet"
    loadingLabel={m.tool_git_cheat_sheet_sheet_loading({}, { locale })}
    filter
  />
  <ApiExample toolSlug="git-cheat-sheet" mode={session.modeSpec} />
</ToolFrame>
