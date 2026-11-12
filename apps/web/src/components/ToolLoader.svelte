<script lang="ts">
  import { onMount, type Component } from 'svelte';
  import { m } from '../paraglide/messages.js';
  import { isToolVisible } from '../lib/catalog.ts';
  import { loadPublicConfig } from '../lib/config.ts';
  import type { Locale } from '../lib/locale.ts';
  import { logWarning } from '../lib/log.ts';
  import { setToolEnv, type ToolEnv } from '../lib/toolContext.ts';
  import { TOOL_UIS } from '../tools/index.ts';
  import type { ToolUiMeta, ToolUiProps } from '../tools/types.ts';

  /**
   * The island in a tool page's #tool-root. It waits for the runtime config and only then imports the tool's own
   * UI chunk: a disabled tool, or a server-only tool while server tools are off, is never loaded or mounted.
   */
  interface Props {
    meta: ToolUiMeta;
    locale: Locale;
  }
  let { meta, locale }: Props = $props();

  // A state proxy: the flags are filled in from config.json before the UI mounts and reads them.
  const env = $state<{ -readonly [K in keyof ToolEnv]: ToolEnv[K] }>({
    locale: 'en',
    apiEnabled: false,
    serverTools: false,
  });
  setToolEnv(env);

  let phase = $state<'loading' | 'ready' | 'unavailable' | 'failed'>('loading');
  let Ui = $state.raw<Component<ToolUiProps> | undefined>();
  let params = $state.raw(new URLSearchParams());

  onMount(async () => {
    env.locale = locale;
    const config = await loadPublicConfig();
    if (!isToolVisible({ slug: meta.slug, serverOnly: meta.serverOnly }, config)) {
      phase = 'unavailable';
      return;
    }
    env.apiEnabled = config.apiEnabled;
    env.serverTools = config.serverTools;
    const load = Object.hasOwn(TOOL_UIS, meta.slug) ? TOOL_UIS[meta.slug] : undefined;
    try {
      if (!load) throw new Error(`no UI for ${meta.slug}`);
      Ui = (await load()).default;
      params = new URLSearchParams(location.search);
      phase = 'ready';
    } catch (error) {
      logWarning('ToolLoader', `the UI of ${meta.slug} could not be loaded`, error);
      phase = 'failed';
    }
  });
</script>

{#if phase === 'loading'}
  <p class="text-base-content/60 flex items-center gap-2 text-sm" aria-busy="true">
    <span class="loading loading-spinner loading-sm" aria-hidden="true"></span>
    {m.ui_loading_tool({}, { locale })}
  </p>
{:else if phase === 'ready' && Ui}
  <Ui tool={meta} initialMode={params.get('mode') ?? undefined} initialParams={params} />
{:else if phase === 'failed'}
  <div class="alert alert-error alert-soft">{m.ui_load_failed({}, { locale })}</div>
{/if}
