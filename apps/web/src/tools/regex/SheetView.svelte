<script lang="ts" module>
  export interface SheetEntry {
    id: string;
    section: string;
    syntax: string;
    meaning: string;
  }
</script>

<script lang="ts">
  import { cheatSheetModeSpec, regexSpec } from '@tooly/tools/specs/regex';
  import { onMount } from 'svelte';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import CopyButton from '../../components/CopyButton.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import { errorText } from '../../lib/errorText.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { SHEET_MEANINGS, SHEET_SECTIONS } from './meanings.ts';

  interface Props {
    /** Kept by the parent, so switching tabs does not ask the worker for the same sheet again. */
    entries: SheetEntry[] | undefined;
  }
  let { entries = $bindable() }: Props = $props();
  const { locale } = getToolEnv();

  let failed = $state<string | undefined>();

  onMount(async () => {
    if (entries !== undefined) return;
    const result = await runMode(regexSpec, cheatSheetModeSpec, {});
    if (result.ok) entries = (result.output as { entries: SheetEntry[] }).entries;
    else failed = errorText(result, locale);
  });

  const sections = $derived(
    Object.entries(SHEET_SECTIONS).map(([id, title]) => ({
      id,
      title: title({}, { locale }),
      entries: (entries ?? []).filter((entry) => entry.section === id),
    })),
  );
</script>

<ToolErrorBanner message={failed} />
{#if entries === undefined && failed === undefined}
  <p class="text-base-content/60 text-sm">{m.tool_regex_sheet_loading({}, { locale })}</p>
{/if}
{#each sections as section (section.id)}
  {#if section.entries.length > 0}
    <section aria-labelledby="regex-sheet-{section.id}" class="flex flex-col gap-2">
      <h2 id="regex-sheet-{section.id}" class="text-base font-semibold">{section.title}</h2>
      <ul class="divide-base-300 border-base-300 divide-y rounded-field border">
        {#each section.entries as entry (entry.id)}
          <li class="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
            <code class="bg-base-200 min-w-24 rounded px-2 py-1 font-mono text-sm break-all">{entry.syntax}</code>
            <CopyButton
              text={() => entry.syntax}
              accessibleName={m.ui_copy_value({ label: entry.syntax }, { locale })}
            />
            <span class="min-w-48 flex-1 text-sm">{SHEET_MEANINGS[entry.id]?.({}, { locale }) ?? entry.meaning}</span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
{/each}
<ApiExample toolSlug="regex" mode={cheatSheetModeSpec} />
