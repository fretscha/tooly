<script lang="ts">
  import { httpStatusSpec as spec, listModeSpec } from '@tooly/tools/specs/http-status';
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
  import { HTTP_STATUS_MEANINGS, HTTP_STATUS_SECTIONS } from './meanings.ts';

  let { tool, initialMode, initialParams }: ToolUiProps = $props();
  const { locale } = getToolEnv();
  // The session reads the URL and storage once, when the UI mounts.
  // svelte-ignore state_referenced_locally
  const session = createToolSession(spec, initialMode, initialParams);

  const start = session.initial('list')['query'];
  // The search box narrows the sheet in place; the one `list` run below asks for everything.
  let query = $state(typeof start === 'string' ? start : '');
  let entries = $state.raw<ReferenceEntry[] | undefined>();
  let failed = $state<string | undefined>();

  onMount(async () => {
    const result = await runMode(spec, listModeSpec, {});
    if (result.ok) {
      const rows = (
        result.output as { entries: Array<{ code: number; name: string; category: string; description: string }> }
      ).entries;
      entries = rows.map(({ code, name, category, description }) => ({
        id: String(code),
        section: category,
        term: `${String(code)} ${name}`,
        meaning: description,
      }));
    } else failed = errorText(result, locale);
  });

  $effect(() => {
    session.sync({ query });
  });

  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame
  slug="http-status"
  {modes}
  mode={session.mode}
  onmodechange={(id: string) => {
    session.mode = id;
  }}
>
  <ReferenceSheet
    {entries}
    {failed}
    meanings={HTTP_STATUS_MEANINGS}
    sectionLabel={HTTP_STATUS_SECTIONS}
    idPrefix="http-status-sheet"
    loadingLabel={m.tool_http_status_sheet_loading({}, { locale })}
    filter
    bind:query
  />
  <ApiExample toolSlug="http-status" mode={session.modeSpec} />
</ToolFrame>
