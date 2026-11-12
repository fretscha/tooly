<script lang="ts">
  import { m } from '../../paraglide/messages.js';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import type { LookupOutput } from './lookup.ts';

  interface Props {
    output: LookupOutput;
    stale: boolean;
  }
  let { output, stale }: Props = $props();
  const { locale } = getToolEnv();

  function statusText(result: LookupOutput['results'][number]): string {
    switch (result.error) {
      case 'not-found':
        return m.dns_not_found({}, { locale });
      case 'timeout':
        return m.dns_lookup_timeout({}, { locale });
      case 'failed':
        return m.dns_lookup_failed({}, { locale });
      default:
        return m.dns_found({ count: String(result.records.length) }, { locale });
    }
  }
</script>

<div class="overflow-x-auto" class:opacity-60={stale} data-stale={stale}>
  {#if stale}<p class="text-warning text-xs">{m.ui_stale({}, { locale })}</p>{/if}
  <table class="table-sm table">
    <caption class="text-left text-sm font-medium">{m.dns_results({ name: output.name }, { locale })}</caption>
    <thead>
      <tr>
        <th scope="col">{m.dns_type({}, { locale })}</th>
        <th scope="col">{m.dns_records({}, { locale })}</th>
        <th scope="col">{m.dns_status({}, { locale })}</th>
      </tr>
    </thead>
    <tbody>
      {#each output.results as result (result.type)}
        <tr>
          <th scope="row" class="font-mono">{result.type}</th>
          <td>
            <ul class="font-mono text-sm break-all">
              {#each result.records as record, index (index)}<li>{record}</li>{/each}
            </ul>
          </td>
          <td class:text-error={result.error === 'failed' || result.error === 'timeout'}>{statusText(result)}</td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>
