<script lang="ts">
  import { tick } from 'svelte';
  import { m } from '../../paraglide/messages.js';
  import OutputPane from '../../components/OutputPane.svelte';
  import TextInput from '../../components/TextInput.svelte';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import type { ToolUiProps } from '../types.ts';
  import {
    MAX_NAME_LENGTH,
    MAX_SUITES,
    MAX_UNIT_LENGTH,
    MAX_VALUES_LENGTH,
    formatNumber,
    formatRatio,
    formatWithUnit,
    parseValues,
    summarise,
    toBulletList,
    toMarkdownTable,
  } from './stats.ts';

  let { tool }: ToolUiProps = $props();
  const { locale } = getToolEnv();

  interface Suite {
    id: number;
    name: string;
    values: string;
  }

  // A counter, not the position, so a field keeps its id (and its focus) when a suite before it is removed.
  let nextId = 0;
  const blank = (): Suite => ({ id: nextId++, name: '', values: '' });

  const suites = $state<Suite[]>([blank(), blank()]);
  let unit = $state('');

  const suiteLabel = (number: number): string => m.tool_benchmark_suite_n({ number }, { locale });
  // A suite without a name is still told apart by its number, in the table, the exports and the Remove button.
  const displayName = (suite: Suite, index: number): string => suite.name.trim() || suiteLabel(index + 1);

  // The limits are also applied here because a value set by a script or a paste bypasses the fields' own limits.
  const parsed = $derived(suites.map((suite) => parseValues(suite.values.slice(0, MAX_VALUES_LENGTH))));
  const named = (label: (number: number) => string) =>
    summarise(
      suites.map((suite, index) => ({
        name: (suite.name.trim() || label(index + 1)).slice(0, MAX_NAME_LENGTH),
        values: parsed[index]?.values ?? [],
      })),
    );
  const rows = $derived(named(suiteLabel));
  // The exports are pasted into READMEs and stay English, so a nameless suite is "Suite N" there in every locale.
  const exportRows = $derived(named((number) => `Suite ${String(number)}`));
  const cleanUnit = $derived(unit.slice(0, MAX_UNIT_LENGTH));
  const markdown = $derived(toMarkdownTable(exportRows, cleanUnit));
  const list = $derived(toBulletList(exportRows, cleanUnit));

  const ignoredText = (count: number): string | undefined =>
    count === 0
      ? undefined
      : count === 1
        ? m.tool_benchmark_ignored_one({}, { locale })
        : m.tool_benchmark_ignored({ count: count.toLocaleString(locale) }, { locale });

  async function focusName(id: number): Promise<void> {
    await tick();
    document.getElementById(`benchmark-name-${String(id)}`)?.focus();
  }

  function add(): void {
    if (suites.length >= MAX_SUITES) return;
    const suite = blank();
    suites.push(suite);
    void focusName(suite.id);
  }

  function remove(index: number): void {
    if (suites.length <= 1) return;
    suites.splice(index, 1);
    // The suite that moved into the gap, or the one before when the last was removed.
    const neighbour = suites[Math.min(index, suites.length - 1)];
    if (neighbour) void focusName(neighbour.id);
  }

  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame slug="benchmark" {modes} mode="build" onmodechange={() => undefined}>
  <p class="text-base-content/70 text-sm">{m.tool_benchmark_intro({}, { locale })}</p>

  <div class="flex flex-col gap-4">
    {#each suites as suite, index (suite.id)}
      <fieldset class="border-base-300 flex min-w-0 flex-col gap-3 rounded-box border p-3">
        <legend class="px-1 text-sm font-semibold">{suiteLabel(index + 1)}</legend>
        <TextInput
          id="benchmark-name-{suite.id}"
          label={m.tool_benchmark_suite_name({}, { locale })}
          bind:value={suite.name}
          multiline={false}
          maxlength={MAX_NAME_LENGTH}
        />
        <TextInput
          id="benchmark-values-{suite.id}"
          label={m.tool_benchmark_suite_values({}, { locale })}
          bind:value={suite.values}
          rows={3}
          maxlength={MAX_VALUES_LENGTH}
          hint={ignoredText(parsed[index]?.invalid ?? 0)}
        />
        <div>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            disabled={suites.length <= 1}
            aria-label={m.tool_benchmark_remove_named({ name: displayName(suite, index) }, { locale })}
            onclick={() => {
              remove(index);
            }}
          >
            {m.tool_benchmark_remove({}, { locale })}
          </button>
        </div>
      </fieldset>
    {/each}
  </div>

  <div class="flex flex-wrap items-center gap-3">
    <button type="button" class="btn btn-sm" disabled={suites.length >= MAX_SUITES} onclick={add}>
      {m.tool_benchmark_add({}, { locale })}
    </button>
    {#if suites.length >= MAX_SUITES}
      <span class="text-base-content/70 text-sm">{m.tool_benchmark_limit({ count: MAX_SUITES }, { locale })}</span>
    {/if}
  </div>

  <div class="max-w-xs">
    <TextInput
      id="benchmark-unit"
      label={m.tool_benchmark_unit({}, { locale })}
      bind:value={unit}
      multiline={false}
      maxlength={MAX_UNIT_LENGTH}
    />
  </div>

  <h2 class="text-lg font-semibold">{m.tool_benchmark_results({}, { locale })}</h2>
  {#if rows.length === 0}
    <p class="text-base-content/70">{m.tool_benchmark_empty({}, { locale })}</p>
  {:else}
    <div class="overflow-x-auto">
      <table class="table" aria-label={m.tool_benchmark_results({}, { locale })} data-testid="benchmark-table">
        <thead>
          <tr>
            <th scope="col">{m.tool_benchmark_col_position({}, { locale })}</th>
            <th scope="col">{m.tool_benchmark_col_suite({}, { locale })}</th>
            <th scope="col">{m.tool_benchmark_col_samples({}, { locale })}</th>
            <th scope="col">{m.tool_benchmark_col_mean({}, { locale })}</th>
            <th scope="col">{m.tool_benchmark_col_variance({}, { locale })}</th>
            <th scope="col">{m.tool_benchmark_col_ratio({}, { locale })}</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as row (row.position)}
            <tr>
              <td>{row.position}</td>
              <th scope="row" class="break-words">{row.name}</th>
              <td>{row.samples}</td>
              <td>{formatWithUnit(row.mean, cleanUnit)}</td>
              <td>{formatNumber(row.variance)}</td>
              <td>{formatRatio(row.ratio)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}

  <div class="grid min-w-0 gap-4 lg:grid-cols-2">
    <OutputPane
      id="benchmark-markdown"
      label={m.tool_benchmark_export_markdown({}, { locale })}
      text={rows.length === 0 ? '' : markdown}
      filename="benchmark.md"
      rows={6}
      wrap={false}
    />
    <OutputPane
      id="benchmark-list"
      label={m.tool_benchmark_export_list({}, { locale })}
      text={list}
      filename="benchmark.txt"
      rows={6}
    />
  </div>
  {#if locale !== 'en'}
    <p class="text-base-content/70 text-sm">{m.tool_benchmark_export_note({}, { locale })}</p>
  {/if}
</ToolFrame>
