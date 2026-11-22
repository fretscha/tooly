<script lang="ts">
  import { m } from '../paraglide/messages.js';
  import { getToolEnv } from '../lib/toolContext.ts';
  import type { ReferenceEntry, ReferenceMessage } from '../lib/referenceSheet.ts';
  import CopyButton from './CopyButton.svelte';
  import TextInput from './TextInput.svelte';
  import ToolErrorBanner from './ToolErrorBanner.svelte';

  /**
   * A reference sheet: entries grouped in sections, each a term with a copy button and its meaning. The meanings
   * and the section titles come from message maps the tool lists one by one (see regex/meanings.ts), so a build
   * bundles only the messages the tool uses. With `filter`, a search box narrows the entries, as text.
   */
  interface Props {
    /** undefined while the sheet is loading. */
    entries: ReferenceEntry[] | undefined;
    meanings: Readonly<Record<string, ReferenceMessage | undefined>>;
    /** The sections in the order they are shown, with their titles. */
    sectionLabel: Readonly<Record<string, ReferenceMessage>>;
    /** Prefix of the heading ids; unique on the page. */
    idPrefix: string;
    loadingLabel: string;
    failed?: string | undefined;
    filter?: boolean;
    /** The text typed in the search box; bindable, so a tool can keep it in the URL. */
    query?: string;
  }
  let {
    entries,
    meanings,
    sectionLabel,
    idPrefix,
    loadingLabel,
    failed,
    filter = false,
    query = $bindable(''),
  }: Props = $props();
  const { locale } = getToolEnv();

  const meaningOf = (entry: ReferenceEntry): string => meanings[entry.id]?.({}, { locale }) ?? entry.meaning;

  const shown = $derived.by(() => {
    const wanted = query.trim().toLowerCase();
    const all = entries ?? [];
    if (!filter || wanted === '') return all;
    return all.filter((entry) => `${entry.term} ${meaningOf(entry)}`.toLowerCase().includes(wanted));
  });

  const sections = $derived(
    Object.entries(sectionLabel).map(([id, title]) => ({
      id,
      title: title({}, { locale }),
      entries: shown.filter((entry) => entry.section === id),
    })),
  );
  const nothing = $derived(entries !== undefined && shown.length === 0);
</script>

<ToolErrorBanner message={failed} />
{#if entries === undefined && failed === undefined}
  <p class="text-base-content/60 text-sm">{loadingLabel}</p>
{/if}
{#if filter && entries !== undefined}
  <TextInput
    id="{idPrefix}-filter"
    label={m.ui_reference_filter({}, { locale })}
    bind:value={query}
    multiline={false}
    maxlength={64}
  />
{/if}
{#if filter}
  <!-- Present from the start, so a screen reader hears the text appear when a filter leaves nothing. -->
  <p role="status" class="text-base-content/70 text-sm empty:hidden">
    {nothing ? m.ui_reference_no_matches({}, { locale }) : ''}
  </p>
{/if}
{#each sections as section (section.id)}
  {#if section.entries.length > 0}
    <section aria-labelledby="{idPrefix}-{section.id}" class="flex flex-col gap-2">
      <h2 id="{idPrefix}-{section.id}" class="text-base font-semibold">{section.title}</h2>
      <ul class="divide-base-300 border-base-300 divide-y rounded-field border">
        {#each section.entries as entry (entry.id)}
          <li class="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
            <code class="bg-base-200 min-w-24 rounded px-2 py-1 font-mono text-sm break-all">{entry.term}</code>
            <CopyButton text={() => entry.term} accessibleName={m.ui_copy_value({ label: entry.term }, { locale })} />
            <span class="min-w-48 flex-1 text-sm">{meaningOf(entry)}</span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
{/each}
