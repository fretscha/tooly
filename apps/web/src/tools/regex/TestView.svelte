<script lang="ts">
  import { REGEX_FLAG_IDS, regexSpec, testModeSpec } from '@tooly/tools/specs/regex';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import TextInput from '../../components/TextInput.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import { bannerErrorText, fieldErrorText } from '../../lib/errorText.ts';
  import { runMode } from '../../lib/runMode.ts';
  import type { RunResult } from '../../lib/runResult.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { createToolRun } from '../../lib/toolRun.svelte.ts';
  import { matchTable } from './matchTable.ts';
  import { segmentText } from './segments.ts';

  interface Props {
    pattern: string;
    text: string;
    flags: string[];
  }
  let { pattern = $bindable(), text = $bindable(), flags = $bindable() }: Props = $props();
  const { locale } = getToolEnv();

  const FLAG_LABELS: Record<string, () => string> = {
    i: () => m.tool_regex_flag_i({}, { locale }),
    m: () => m.tool_regex_flag_m({}, { locale }),
    s: () => m.tool_regex_flag_s({}, { locale }),
    u: () => m.tool_regex_flag_u({}, { locale }),
    v: () => m.tool_regex_flag_v({}, { locale }),
    y: () => m.tool_regex_flag_y({}, { locale }),
  };

  interface Match {
    index: number;
    end: number;
    text: string;
    groups: (string | null)[];
    named: { name: string; value: string | null }[];
  }
  interface RegexTestResult {
    count: number;
    truncated: boolean;
    matches: Match[];
  }
  interface Shown {
    result: RegexTestResult;
    // The text the result was computed for: the text box may already hold a newer one, and the match positions
    // only fit the old one.
    text: string;
  }

  const run = createToolRun(async (job: { pattern: string; flags: string[]; text: string }): Promise<RunResult> => {
    const result = await runMode(regexSpec, testModeSpec, job);
    if (!result.ok) return result;
    // The output was checked against the mode's output schema on its way here.
    const shown: Shown = { result: result.output as RegexTestResult, text: job.text };
    return { ok: true, output: shown };
  });

  $effect(() => {
    const job = { pattern, flags: [...flags], text };
    // An empty pattern matches everywhere, which is never what someone who has not typed one yet wants to see.
    if (pattern === '') run.reset();
    else run.schedule(job);
  });

  function toggle(flag: string, on: boolean): void {
    // In the canonical order, so the same flags always give the same URL.
    flags = REGEX_FLAG_IDS.filter((id) => (id === flag ? on : flags.includes(id)));
  }

  const shown = $derived(run.output as Shown | undefined);
  const segments = $derived(shown ? segmentText(shown.text, shown.result.matches) : []);
  const table = $derived(shown ? matchTable(shown.result.matches) : { rows: [], shortened: false, omitted: 0 });
  const count = $derived(
    shown === undefined
      ? ''
      : shown.result.count === 0
        ? m.tool_regex_count_none({}, { locale })
        : shown.result.count === 1
          ? m.tool_regex_count_one({}, { locale })
          : m.tool_regex_count({ count: shown.result.count.toLocaleString(locale) }, { locale }),
  );
  const banner = $derived(bannerErrorText(run.error, ['pattern'], locale));
</script>

<div class="grid min-w-0 gap-4">
  <TextInput
    id="regex-pattern"
    label={m.tool_regex_field_pattern({}, { locale })}
    bind:value={pattern}
    multiline={false}
    maxlength={1_000}
    error={fieldErrorText(run.error, 'pattern', locale)}
  />
  <fieldset class="flex flex-wrap gap-x-5 gap-y-2">
    <legend class="mb-1 text-sm font-medium">{m.tool_regex_field_flags({}, { locale })}</legend>
    {#each REGEX_FLAG_IDS as flag (flag)}
      <label class="flex cursor-pointer items-center gap-2 text-sm">
        <input
          type="checkbox"
          class="checkbox checkbox-sm"
          checked={flags.includes(flag)}
          onchange={(event) => {
            toggle(flag, event.currentTarget.checked);
          }}
        />
        <span>{FLAG_LABELS[flag]?.() ?? flag}</span>
      </label>
    {/each}
  </fieldset>
  <TextInput
    id="regex-text"
    label={m.tool_regex_field_text({}, { locale })}
    bind:value={text}
    rows={8}
    maxlength={100_000}
    showCount
    error={fieldErrorText(run.error, 'text', locale)}
  />
</div>
<ToolErrorBanner message={banner} />
{#if shown}
  <section aria-labelledby="regex-highlight-title" class="flex flex-col gap-2" class:opacity-60={run.stale}>
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h2 id="regex-highlight-title" class="text-sm font-medium">{m.tool_regex_highlighted({}, { locale })}</h2>
      <p class="text-sm tabular-nums" data-testid="regex-count">{count}</p>
    </div>
    {#if run.stale}<p class="text-warning text-xs">{m.ui_stale({}, { locale })}</p>{/if}
    {#if shown.result.truncated}
      <p class="text-warning text-sm">
        {m.tool_regex_truncated({ max: shown.result.count.toLocaleString(locale) }, { locale })}
      </p>
    {/if}
    <!-- Every segment is a Svelte text node, never markup: the text and the matches are not trusted. -->
    <div
      class="border-base-300 bg-base-100 max-h-80 overflow-auto rounded-field border p-3 font-mono text-sm break-words whitespace-pre-wrap"
      data-testid="regex-highlight"
    >
      {#each segments as segment, position (position)}
        {#if segment.kind === 'plain'}<span>{segment.text}</span>{:else if segment.style === 'empty'}<mark
            data-style="empty"
            class="border-error inline-block h-[1.2em] w-0 border-l-2 bg-transparent align-middle"
            title={m.tool_regex_match_empty({}, { locale })}
          ></mark>{:else}<mark
            data-style={segment.style}
            class={segment.style === 'a' ? 'bg-warning/50 text-inherit' : 'bg-info/40 text-inherit'}
            >{segment.text}</mark
          >{/if}
      {/each}
    </div>
    {#if table.shortened}
      <p class="text-base-content/70 text-xs">{m.tool_regex_table_cut({}, { locale })}</p>
    {/if}
    {#if table.omitted > 0}
      <p class="text-base-content/70 text-xs">
        {table.omitted === 1
          ? m.tool_regex_table_omitted_one({}, { locale })
          : m.tool_regex_table_omitted({ count: table.omitted.toLocaleString(locale) }, { locale })}
      </p>
    {/if}
    {#if table.rows.length > 0}
      <div class="max-h-96 overflow-auto">
        <table class="table-sm table" aria-label={m.tool_regex_matches_label({}, { locale })}>
          <thead>
            <tr>
              <th>{m.tool_regex_col_position({}, { locale })}</th>
              <th>{m.tool_regex_col_match({}, { locale })}</th>
              <th>{m.tool_regex_col_groups({}, { locale })}</th>
            </tr>
          </thead>
          <tbody>
            {#each table.rows as match, position (position)}
              <tr>
                <td class="tabular-nums">{match.index}</td>
                <td class="font-mono break-all whitespace-pre-wrap">
                  {#if match.text === ''}<em class="text-base-content/60">{m.tool_regex_match_empty({}, { locale })}</em
                    >{:else}{match.text}{/if}
                </td>
                <td>
                  {#if match.groups.length > 0}
                    <ul class="flex flex-col gap-1">
                      {#each match.groups as group, number (number)}
                        <li class="font-mono break-all whitespace-pre-wrap">
                          <span class="text-base-content/60">{number + 1}</span>
                          {#if group === null}<em class="text-base-content/60"
                              >{m.tool_regex_group_unset({}, { locale })}</em
                            >{:else}{group}{/if}
                        </li>
                      {/each}
                      {#each match.named as named (named.name)}
                        <li class="font-mono break-all whitespace-pre-wrap">
                          <span class="text-base-content/60">{named.name}</span>
                          {#if named.value === null}<em class="text-base-content/60"
                              >{m.tool_regex_group_unset({}, { locale })}</em
                            >{:else}{named.value}{/if}
                        </li>
                      {/each}
                    </ul>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>
{/if}
<ApiExample toolSlug="regex" mode={testModeSpec} />
