<script lang="ts">
  import { otpSpec } from '@tooly/tools/specs/otp';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { createToolSession } from '../../lib/toolSession.svelte.ts';
  import type { ToolUiProps } from '../types.ts';
  import GenerateView from './GenerateView.svelte';
  import { defaultParams } from './params.ts';
  import VerifyView from './VerifyView.svelte';

  /**
   * The secret and the codes live only in this component's memory. No OTP mode declares urlFields or persistFields
   * and the session is synced with an empty object, so only the mode id can reach the URL.
   */
  let { tool, initialMode, initialParams }: ToolUiProps = $props();
  // The session reads the URL and storage once, when the UI mounts.
  // svelte-ignore state_referenced_locally
  const session = createToolSession(otpSpec, initialMode, initialParams);

  // Kept here so the secret and the settings survive a switch between the two tabs.
  let params = $state(defaultParams());
  let status = $state<string | undefined>();

  $effect(() => {
    session.sync({});
  });

  // "New secret" is the button of the generate view, not a tab: a mode without input that only yields a secret
  // would read oddly as a tab. A link to ?mode=new-secret still lands on the generate view.
  const active = $derived(session.mode === 'verify' ? 'verify' : 'generate');
  const modes = $derived(
    tool.modes.filter((mode) => mode.id !== 'new-secret').map((mode) => ({ id: mode.id, label: mode.title })),
  );
</script>

<ToolFrame
  slug="otp"
  {modes}
  mode={active}
  onmodechange={(id: string) => {
    session.mode = id;
  }}
  {status}
>
  {#if active === 'verify'}
    <VerifyView bind:params bind:status />
  {:else}
    <GenerateView bind:params bind:status />
  {/if}
</ToolFrame>
