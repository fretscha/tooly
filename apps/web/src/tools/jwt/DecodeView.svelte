<script lang="ts">
  import { jwtTool } from '@tooly/tools/tools/jwt';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import TextInput from '../../components/TextInput.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import { bannerErrorText, fieldErrorText } from '../../lib/errorText.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { failure } from '../../lib/runResult.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { createToolRun } from '../../lib/toolRun.svelte.ts';
  import { timeClaims } from './claims.ts';

  interface Props {
    token: string;
    status: string | undefined;
  }
  let { token = $bindable(), status = $bindable() }: Props = $props();
  const { locale } = getToolEnv();
  const mode = jwtTool.modes.find((candidate) => candidate.id === 'decode');

  const run = createToolRun((value: string) =>
    mode ? runMode(jwtTool, mode, { token: value }) : Promise.resolve(failure('internal', 'missing mode')),
  );
  $effect(() => {
    if (token.trim() === '') run.reset();
    else run.schedule(token.trim());
  });

  interface Decoded {
    header: Record<string, unknown>;
    payload: Record<string, unknown>;
    signature: string;
  }
  const decoded = $derived(run.output as Decoded | undefined);
  const banner = $derived(bannerErrorText(run.error, ['token'], locale));
  $effect(() => {
    status = banner;
  });
  const json = (value: unknown) => JSON.stringify(value, null, 2);
</script>

<TextInput
  id="jwt-decode-token"
  label={m.jwt_token({}, { locale })}
  bind:value={token}
  rows={4}
  error={fieldErrorText(run.error, 'token', locale)}
/>
<ToolErrorBanner message={banner} />
{#if decoded}
  <div class="grid min-w-0 gap-4 lg:grid-cols-2" class:opacity-60={run.stale} data-stale={run.stale}>
    {#if run.stale}<p class="text-warning text-xs lg:col-span-2">{m.ui_stale({}, { locale })}</p>{/if}
    <section aria-labelledby="jwt-header" class="border-secondary min-w-0 border-l-4 pl-3">
      <h2 id="jwt-header" class="text-secondary text-sm font-semibold">{m.jwt_header({}, { locale })}</h2>
      <pre class="overflow-x-auto text-sm">{json(decoded.header)}</pre>
    </section>
    <section aria-labelledby="jwt-payload" class="border-primary min-w-0 border-l-4 pl-3">
      <h2 id="jwt-payload" class="text-primary text-sm font-semibold">{m.jwt_payload({}, { locale })}</h2>
      <pre class="overflow-x-auto text-sm">{json(decoded.payload)}</pre>
      {#if timeClaims(decoded.payload).length > 0}
        <ul class="mt-2 text-sm">
          {#each timeClaims(decoded.payload) as item (item.claim)}
            <li><code>{item.claim}</code>: {m.jwt_time_claim({ date: item.date }, { locale })}</li>
          {/each}
        </ul>
      {/if}
    </section>
    <section aria-labelledby="jwt-signature" class="border-accent min-w-0 border-l-4 pl-3 lg:col-span-2">
      <h2 id="jwt-signature" class="text-accent text-sm font-semibold">{m.jwt_signature({}, { locale })}</h2>
      <p class="font-mono text-sm break-all">{decoded.signature}</p>
    </section>
  </div>
{/if}
{#if mode}<ApiExample toolSlug="jwt" {mode} />{/if}
