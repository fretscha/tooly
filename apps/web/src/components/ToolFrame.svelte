<script lang="ts">
  import type { Snippet } from 'svelte';
  import { m } from '../paraglide/messages.js';
  import { getToolEnv, setAnnouncer } from '../lib/toolContext.ts';
  import ModeTabs from './ModeTabs.svelte';

  /**
   * The frame every tool UI renders in: mode tabs, the tab panel and the tool's single polite live region. Child
   * components announce through the context; `status` (usually the current error text) is announced on change.
   */
  interface Props {
    slug: string;
    modes: ReadonlyArray<{ id: string; label: string }>;
    mode: string;
    onmodechange: (id: string) => void;
    status?: string | undefined;
    children: Snippet;
  }
  let { slug, modes, mode, onmodechange, status, children }: Props = $props();
  const { locale } = getToolEnv();

  let message = $state('');
  let generation = 0;
  function announce(text: string): void {
    // Clearing first makes screen readers repeat a message that is identical to the previous one.
    message = '';
    generation += 1;
    const current = generation;
    queueMicrotask(() => {
      if (current === generation) message = text;
    });
  }
  setAnnouncer(announce);

  $effect(() => {
    if (status) announce(status);
  });

  const panelId = $derived(`${slug}-panel`);
</script>

<section class="flex min-w-0 flex-col gap-4" data-tool-ui={slug}>
  {#if modes.length > 1}
    <ModeTabs {modes} active={mode} {panelId} label={m.ui_modes_label({}, { locale })} onchange={onmodechange} />
  {/if}
  <div
    id={panelId}
    class="flex min-w-0 flex-col gap-4"
    role={modes.length > 1 ? 'tabpanel' : undefined}
    aria-labelledby={modes.length > 1 ? `${panelId}-tab-${mode}` : undefined}
  >
    {@render children()}
  </div>
  <div class="sr-only" role="status" aria-live="polite" aria-atomic="true">{message}</div>
</section>
