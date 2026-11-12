<script lang="ts">
  import { jwtTool } from '@tooly/tools/tools/jwt';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import SecretInput from '../../components/SecretInput.svelte';
  import TextInput from '../../components/TextInput.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import { bannerErrorText, fieldErrorText } from '../../lib/errorText.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { failure } from '../../lib/runResult.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { createToolRun } from '../../lib/toolRun.svelte.ts';

  interface Props {
    token: string;
    key: string;
    status: string | undefined;
  }
  let { token = $bindable(), key = $bindable(), status = $bindable() }: Props = $props();
  const { locale } = getToolEnv();
  const mode = jwtTool.modes.find((candidate) => candidate.id === 'verify');

  // Verification runs in the worker, in memory only; the key is never written anywhere.
  const run = createToolRun((input: { token: string; key: string }) =>
    mode ? runMode(jwtTool, mode, input) : Promise.resolve(failure('internal', 'missing mode')),
  );
  $effect(() => {
    if (token.trim() === '' || key === '') run.reset();
    else run.schedule({ token: token.trim(), key });
  });

  interface Verified {
    signatureValid: boolean;
    expired: boolean;
    notYetValid: boolean;
    reason?: string;
  }
  const result = $derived(run.output as Verified | undefined);
  const banner = $derived(bannerErrorText(run.error, ['token', 'key'], locale));
  $effect(() => {
    status = banner;
  });
</script>

<TextInput
  id="jwt-verify-token"
  label={m.jwt_token({}, { locale })}
  bind:value={token}
  rows={4}
  error={fieldErrorText(run.error, 'token', locale)}
/>
<SecretInput
  id="jwt-verify-key"
  label={m.jwt_key({}, { locale })}
  bind:value={key}
  hint={m.jwt_key_hint({}, { locale })}
  error={fieldErrorText(run.error, 'key', locale)}
/>
<ToolErrorBanner message={banner} />
{#if result}
  <div class="flex flex-col gap-2" class:opacity-60={run.stale} data-stale={run.stale}>
    {#if run.stale}<p class="text-warning text-xs">{m.ui_stale({}, { locale })}</p>{/if}
    <ul class="flex flex-wrap gap-2">
      <li class="badge {result.signatureValid ? 'badge-success' : 'badge-error'} badge-soft">
        {result.signatureValid ? m.jwt_signature_valid({}, { locale }) : m.jwt_signature_invalid({}, { locale })}
      </li>
      <li class="badge {result.expired ? 'badge-error' : 'badge-ghost'} badge-soft">
        {result.expired ? m.jwt_expired({}, { locale }) : m.jwt_not_expired({}, { locale })}
      </li>
      <li class="badge {result.notYetValid ? 'badge-warning' : 'badge-ghost'} badge-soft">
        {result.notYetValid ? m.jwt_not_yet_valid({}, { locale }) : m.jwt_already_valid({}, { locale })}
      </li>
    </ul>
    {#if result.reason}
      <p class="text-sm"><span class="font-medium">{m.jwt_reason({}, { locale })}:</span> {result.reason}</p>
    {/if}
  </div>
{/if}
{#if mode}<ApiExample toolSlug="jwt" {mode} />{/if}
