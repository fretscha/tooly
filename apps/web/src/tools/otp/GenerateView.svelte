<script lang="ts">
  import { untrack } from 'svelte';
  import { otpSpec } from '@tooly/tools/specs/otp';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import CopyButton from '../../components/CopyButton.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import { bannerErrorText, errorText } from '../../lib/errorText.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { failure } from '../../lib/runResult.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { createToolRun } from '../../lib/toolRun.svelte.ts';
  import { createWallClock } from './wallClock.svelte.ts';
  import ParamFields from './ParamFields.svelte';
  import { findMode, modeInput, type OtpParams } from './params.ts';

  interface Props {
    params: OtpParams;
    status: string | undefined;
  }
  let { params = $bindable(), status = $bindable() }: Props = $props();
  const { locale } = getToolEnv();
  const mode = findMode(otpSpec.modes, 'generate');
  const newSecretMode = findMode(otpSpec.modes, 'new-secret');

  interface Codes {
    previous: string;
    current: string;
    next: string;
    remainingSeconds: number;
    /** When the run was asked for; the time left is counted from here. */
    startedAt: number;
  }

  // The codes live in this component's memory only; the mode runs in the worker and nothing is written anywhere.
  const run = createToolRun(async (input: Record<string, unknown>) => {
    if (!mode) return failure('internal', 'missing mode');
    const startedAt = Date.now();
    const result = await runMode(otpSpec, mode, input);
    return result.ok ? { ...result, output: { ...(result.output as object), startedAt } } : result;
  });
  const input = $derived(modeInput(params));
  $effect(() => {
    if (input === undefined) run.reset();
    else run.schedule(input);
  });

  const codes = $derived(run.error ? undefined : (run.output as Codes | undefined));

  // The time left is computed from the clock and the result's start time, not by counting ticks: a throttled
  // background tab delivers few ticks, and the display must still be right when it comes back. A new result can be
  // rendered before the clock catches up with its start time, so a negative elapsed time counts as none (otherwise
  // the countdown reads one second more than the period).
  const clock = createWallClock(() => codes !== undefined);
  const remaining = $derived(
    codes === undefined
      ? 0
      : Math.max(0, codes.remainingSeconds - Math.floor(Math.max(0, clock.now - codes.startedAt) / 1000)),
  );

  // The only run between input changes: when the period rolls over. A failed run is not retried in a loop.
  $effect(() => {
    if (codes === undefined || remaining > 0 || input === undefined) return;
    untrack(() => {
      if (!run.pending) void run.now(input);
    });
  });

  let secretError = $state<string | undefined>();
  async function newSecret(): Promise<void> {
    if (!newSecretMode) return;
    const result = await runMode(otpSpec, newSecretMode, {});
    if (result.ok) {
      params.secret = (result.output as { secret: string }).secret;
      secretError = undefined;
    } else {
      secretError = errorText(result, locale);
    }
  }

  const banner = $derived(
    bannerErrorText(run.error, ['secret', 'algorithm', 'digits', 'period'], locale) ?? secretError,
  );
  $effect(() => {
    status = banner;
  });

  const entries = $derived([
    { id: 'previous', label: m.otp_previous({}, { locale }) },
    { id: 'current', label: m.otp_current({}, { locale }) },
    { id: 'next', label: m.otp_next({}, { locale }) },
  ] as const);
</script>

<ParamFields idPrefix="otp-generate" bind:params error={run.error}>
  {#snippet secretAction()}
    <div>
      <button type="button" class="btn btn-outline btn-sm" onclick={newSecret}>
        {m.otp_new_secret({}, { locale })}
      </button>
    </div>
  {/snippet}
</ParamFields>
<ToolErrorBanner message={banner} />
{#if codes}
  <div class="flex flex-col gap-4" class:opacity-60={run.stale} data-stale={run.stale}>
    <div class="grid min-w-0 gap-3 sm:grid-cols-3">
      {#each entries as entry (entry.id)}
        <section
          aria-label={entry.label}
          class="rounded-box border-base-300 flex min-w-0 flex-col items-center gap-1 border p-3"
          class:border-primary={entry.id === 'current'}
          class:bg-base-200={entry.id === 'current'}
        >
          <h3 class="text-base-content/70 text-xs font-medium">{entry.label}</h3>
          <span data-code class="font-mono tabular-nums {entry.id === 'current' ? 'text-4xl font-bold' : 'text-2xl'}">
            {codes[entry.id]}
          </span>
          <CopyButton
            text={() => codes[entry.id]}
            accessibleName={m.otp_copy_named({ which: entry.label }, { locale })}
          />
        </section>
      {/each}
    </div>
    <div class="flex items-center gap-3">
      <progress
        class="progress progress-primary w-full"
        aria-label={m.otp_remaining_label({}, { locale })}
        value={remaining}
        max={params.period ?? 30}
      ></progress>
      <span class="text-sm whitespace-nowrap tabular-nums">{m.otp_remaining({ seconds: remaining }, { locale })}</span>
    </div>
  </div>
{/if}
{#if mode}<ApiExample toolSlug="otp" {mode} />{/if}
