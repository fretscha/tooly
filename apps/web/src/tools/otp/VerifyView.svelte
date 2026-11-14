<script lang="ts">
  import { otpSpec } from '@tooly/tools/specs/otp';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import NumberField from '../../components/NumberField.svelte';
  import TextInput from '../../components/TextInput.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import { bannerErrorText, fieldErrorText } from '../../lib/errorText.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { failure } from '../../lib/runResult.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { createToolRun } from '../../lib/toolRun.svelte.ts';
  import { untrack } from 'svelte';
  import { createWallClock } from './wallClock.svelte.ts';
  import ParamFields from './ParamFields.svelte';
  import { findMode, modeInput, type OtpParams } from './params.ts';

  interface Props {
    params: OtpParams;
    status: string | undefined;
  }
  let { params = $bindable(), status = $bindable() }: Props = $props();
  const { locale } = getToolEnv();
  const mode = findMode(otpSpec.modes, 'verify');

  let code = $state('');
  let tolerance = $state<number | undefined>(1);

  // Verification runs in the worker, in memory only; neither the secret nor the code is written anywhere.
  // `expires` is the end of the period the verdict was computed in; after it the verdict may no longer hold.
  const run = createToolRun(async (input: Record<string, unknown>) => {
    if (!mode) return failure('internal', 'missing mode');
    const startedAt = Date.now();
    const result = await runMode(otpSpec, mode, input);
    if (!result.ok) return result;
    const length = Number(input['period']) * 1000;
    return {
      ...result,
      output: { ...(result.output as object), expires: (Math.floor(startedAt / length) + 1) * length },
    };
  });
  const input = $derived.by(() => {
    const base = modeInput(params);
    const trimmed = code.trim();
    return base === undefined || trimmed === '' || tolerance === undefined
      ? undefined
      : { ...base, code: trimmed, window: tolerance };
  });
  $effect(() => {
    if (input === undefined) run.reset();
    else run.schedule(input);
  });

  const outcome = $derived(
    run.error ? undefined : (run.output as { valid: boolean; delta?: number; expires: number } | undefined),
  );
  const clock = createWallClock(() => outcome !== undefined);
  const expired = $derived(outcome !== undefined && clock.now >= outcome.expires);
  // A stale verdict is never shown: it is dropped at once and computed again for the current period.
  const result = $derived(expired ? undefined : outcome);
  $effect(() => {
    if (!expired || input === undefined) return;
    untrack(() => {
      if (!run.pending) void run.now(input);
    });
  });
  const banner = $derived(
    bannerErrorText(run.error, ['secret', 'algorithm', 'digits', 'period', 'code', 'window'], locale),
  );
  $effect(() => {
    status = banner;
  });

  function verdict(outcome: { valid: boolean; delta?: number }): string {
    const delta = outcome.delta ?? 0;
    if (!outcome.valid) return m.otp_invalid({}, { locale });
    if (delta === 0) return m.otp_valid_now({}, { locale });
    const count = Math.abs(delta);
    if (delta < 0) {
      return count === 1 ? m.otp_valid_earlier_one({}, { locale }) : m.otp_valid_earlier({ count }, { locale });
    }
    return count === 1 ? m.otp_valid_later_one({}, { locale }) : m.otp_valid_later({ count }, { locale });
  }
</script>

<ParamFields idPrefix="otp-verify" bind:params error={run.error} />
<div class="grid min-w-0 gap-4 sm:grid-cols-2">
  <TextInput
    id="otp-verify-code"
    label={m.otp_code({}, { locale })}
    bind:value={code}
    multiline={false}
    maxlength={8}
    error={fieldErrorText(run.error, 'code', locale)}
  />
  <NumberField
    id="otp-verify-window"
    label={m.otp_window({}, { locale })}
    bind:value={tolerance}
    min={0}
    max={10}
    error={fieldErrorText(run.error, 'window', locale)}
  />
</div>
<ToolErrorBanner message={banner} />
{#if result}
  <div class:opacity-60={run.stale} data-stale={run.stale}>
    <p class="badge {result.valid ? 'badge-success' : 'badge-error'} badge-soft badge-lg">{verdict(result)}</p>
  </div>
{/if}
{#if mode}<ApiExample toolSlug="otp" {mode} />{/if}
