<script lang="ts">
  import { m } from '../paraglide/messages.js';
  import { getToolEnv } from '../lib/toolContext.ts';
  import CopyButton from './CopyButton.svelte';
  import OutputPane from './OutputPane.svelte';

  /**
   * A structured tool result: scalar fields as a definition list, string arrays as lists, arrays of flat objects as
   * tables and anything else as indented JSON. Values are tool output derived from user input, so they are only
   * ever interpolated as text.
   */
  interface Props {
    id: string;
    value: unknown;
    /** Label of an output field (or table column); falls back to the key. */
    label: (key: string) => string;
    /** Label of a string field, or of a string in a list of an output field; the raw value when the tool has none. */
    valueLabel?: (key: string, value: string) => string;
    stale?: boolean;
  }
  let { id, value, label, valueLabel = (_key, entry) => entry, stale = false }: Props = $props();
  const { locale } = getToolEnv();

  type Scalar = string | number | boolean | null;
  type Row = Record<string, unknown>;
  type FlatRow = Record<string, Scalar>;

  const isRecord = (item: unknown): item is Row =>
    typeof item === 'object' && item !== null && !Array.isArray(item) && !(item instanceof Uint8Array);
  const isScalar = (item: unknown): item is Scalar =>
    item === null || ['string', 'number', 'boolean'].includes(typeof item);
  const isStringList = (item: unknown): item is string[] =>
    Array.isArray(item) && item.every((entry) => typeof entry === 'string');
  const isTable = (item: unknown): item is FlatRow[] =>
    Array.isArray(item) && item.length > 0 && item.every((row) => isRecord(row) && Object.values(row).every(isScalar));

  const columns = (rows: FlatRow[]): string[] => [...new Set(rows.flatMap((row) => Object.keys(row)))];
  // A null field (a value the tool has no answer for) reads as a dash, not as the word "null".
  const text = (item: Scalar | undefined): string => (item === undefined ? '' : item === null ? '—' : String(item));

  // An undefined field (an optional output the tool left out) has nothing to show.
  const entries = $derived(isRecord(value) ? Object.entries(value).filter(([, item]) => item !== undefined) : []);
  const scalars = $derived(entries.filter((entry): entry is [string, Scalar] => isScalar(entry[1])));
  const blocks = $derived(
    isRecord(value)
      ? entries.filter(([, item]) => !isScalar(item))
      : ([[m.ui_output({}, { locale }), value]] as Array<[string, unknown]>),
  );
</script>

{#snippet copy(value: string, name: string)}
  {#if value !== ''}
    <CopyButton text={() => value} accessibleName={m.ui_copy_value({ label: name }, { locale })} />
  {/if}
{/snippet}

{#snippet block(key: string, item: unknown, index: number)}
  {@const title = isRecord(value) ? label(key) : key}
  {#if isStringList(item)}
    <div class="flex flex-col gap-1">
      <h3 id="{id}-{index}" class="text-sm font-medium">{title}</h3>
      <ul aria-labelledby="{id}-{index}" class="list-inside list-disc font-mono text-sm">
        {#each item as entry, position (position)}
          <li>
            <span class="break-all whitespace-pre-wrap">{valueLabel(key, entry)}</span>
            {@render copy(entry, title)}
          </li>
        {/each}
      </ul>
    </div>
  {:else if isTable(item)}
    {@const names = columns(item)}
    <div class="overflow-x-auto">
      <table class="table-sm table w-auto">
        <caption class="text-left text-sm font-medium">{title}</caption>
        <thead>
          <tr>
            {#each names as name (name)}
              <th scope="col">{label(name)}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each item as row, position (position)}
            <tr>
              {#each names as name (name)}
                <td class="font-mono break-all">{text(row[name])}</td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <OutputPane id="{id}-{index}" label={title} text={JSON.stringify(item, null, 2)} filename="{key}.json" />
  {/if}
{/snippet}

<div class="flex min-w-0 flex-col gap-4" class:opacity-60={stale} data-stale={stale}>
  {#if stale}<p class="text-warning text-xs">{m.ui_stale({}, { locale })}</p>{/if}
  {#if scalars.length > 0}
    <dl class="grid w-fit grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
      {#each scalars as [key, item] (key)}
        <dt class="text-base-content/60">{label(key)}</dt>
        <dd class="flex items-start gap-2 font-mono">
          <span class="min-w-0 break-all whitespace-pre-wrap"
            >{typeof item === 'string' ? valueLabel(key, item) : text(item)}</span
          >
          {#if typeof item === 'string'}{@render copy(item, label(key))}{/if}
        </dd>
      {/each}
    </dl>
  {/if}
  {#each blocks as [key, item], index (key)}
    {@render block(key, item, index)}
  {/each}
</div>
