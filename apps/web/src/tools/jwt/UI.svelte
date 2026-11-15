<script lang="ts">
  import { jwtSpec } from '@tooly/tools/specs/jwt';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { createToolSession } from '../../lib/toolSession.svelte.ts';
  import type { ToolUiProps } from '../types.ts';
  import DecodeView from './DecodeView.svelte';
  import SignView from './SignView.svelte';
  import VerifyView from './VerifyView.svelte';

  /**
   * Tokens, keys and payloads live only in this component's memory. Every JWT mode is secret and declares no
   * urlFields or persistFields, the session is synced with an empty object (so nothing reaches the URL or storage,
   * not even the mode id), and the API examples are built from the manifest's examples.
   */
  let { tool, initialMode, initialParams }: ToolUiProps = $props();
  // The session reads the URL and storage once, when the UI mounts.
  // svelte-ignore state_referenced_locally
  const session = createToolSession(jwtSpec, initialMode, initialParams);

  let token = $state('');
  let verifyKey = $state('');
  let sign = $state({ payload: '{\n  "sub": "user-123"\n}', header: '', alg: 'HS256', key: '' });
  let status = $state<string | undefined>();

  // Re-runs when the mode changes (session.mode is read inside sync). Every mode is secret, so this only clears a query
  // string the page was opened with (`?mode=` from a link or an alias) and writes nothing.
  $effect(() => {
    session.sync({});
  });

  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame
  slug="jwt"
  {modes}
  mode={session.mode}
  onmodechange={(id: string) => {
    session.mode = id;
  }}
  {status}
>
  {#if session.mode === 'decode'}
    <DecodeView bind:token bind:status />
  {:else if session.mode === 'verify'}
    <VerifyView bind:token bind:key={verifyKey} bind:status />
  {:else}
    <SignView bind:fields={sign} bind:status />
  {/if}
</ToolFrame>
