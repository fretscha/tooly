<script lang="ts">
  import { onDestroy } from 'svelte';
  import { m } from '../../paraglide/messages.js';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import type { ToolUiProps } from '../types.ts';
  import { formatElapsed } from './elapsed.ts';

  /** The clock is a prop so tests drive time by hand; a monotonic clock, so a changed system time cannot skew a lap. */
  let { tool, now = () => performance.now() }: ToolUiProps & { now?: () => number } = $props();
  const { locale } = getToolEnv();

  const MAX_LAPS = 1_000;

  interface Lap {
    lap: number;
    total: number;
  }

  // Time before the current run, so stop and start again carry on from where it stopped.
  let before = 0;
  let startedAt = 0;
  let running = $state(false);
  // A start and stop inside one millisecond leave the time at zero, which still counts as a measurement to reset.
  let started = $state(false);
  let shown = $state(0);
  let laps = $state.raw<Lap[]>([]);
  let frame: number | undefined;

  // Always derived from the clock, never by counting frames: a throttled background tab only shows less often.
  const elapsed = (): number => (running ? before + now() - startedAt : before);

  function tick(): void {
    shown = elapsed();
    frame = requestAnimationFrame(tick);
  }

  function cancel(): void {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  }

  function start(): void {
    startedAt = now();
    running = true;
    started = true;
    tick();
  }

  function stop(): void {
    cancel();
    before = elapsed();
    running = false;
    shown = before;
  }

  function lap(): void {
    const total = elapsed();
    const previous = laps.at(-1)?.total ?? 0;
    laps = [...laps, { lap: total - previous, total }];
    shown = total;
  }

  function reset(): void {
    cancel();
    running = false;
    started = false;
    before = 0;
    shown = 0;
    laps = [];
  }

  onDestroy(cancel);

  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame slug="stopwatch" {modes} mode="run" onmodechange={() => undefined}>
  <p
    role="timer"
    aria-live="off"
    aria-label={m.tool_stopwatch_timer({}, { locale })}
    class="text-center font-mono text-5xl tabular-nums sm:text-7xl"
  >
    {formatElapsed(shown)}
  </p>
  <div class="flex flex-wrap justify-center gap-2">
    <button type="button" class="btn btn-primary" onclick={running ? stop : start}>
      {running ? m.tool_stopwatch_stop({}, { locale }) : m.tool_stopwatch_start({}, { locale })}
    </button>
    <button type="button" class="btn" disabled={!running || laps.length >= MAX_LAPS} onclick={lap}>
      {m.tool_stopwatch_lap({}, { locale })}
    </button>
    <button type="button" class="btn" disabled={!started} onclick={reset}>
      {m.tool_stopwatch_reset({}, { locale })}
    </button>
  </div>
  {#if laps.length > 0}
    <div class="overflow-x-auto">
      <table class="table-zebra table font-mono tabular-nums" aria-label={m.tool_stopwatch_laps({}, { locale })}>
        <thead>
          <tr>
            <th scope="col">{m.tool_stopwatch_col_lap({}, { locale })}</th>
            <th scope="col">{m.tool_stopwatch_col_lap_time({}, { locale })}</th>
            <th scope="col">{m.tool_stopwatch_col_total({}, { locale })}</th>
          </tr>
        </thead>
        <tbody>
          {#each laps as entry, index (index)}
            <tr>
              <td>{index + 1}</td>
              <td>{formatElapsed(entry.lap)}</td>
              <td>{formatElapsed(entry.total)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</ToolFrame>
