<script lang="ts">
  import { onMount } from 'svelte';
  import { m } from '../paraglide/messages.js';
  import { formSetup, type FormSetup } from '../lib/formSetup.ts';
  import { logWarning } from '../lib/log.ts';
  import { getToolEnv } from '../lib/toolContext.ts';
  import { SPECS } from '../tools/specs.ts';
  import type { ToolUiProps } from '../tools/types.ts';
  import FormView from './FormView.svelte';

  /**
   * The UI of every tool without one of its own (no entry in TOOL_UIS): a form derived from the mode schemas. Browser
   * modes take their schemas from the tool's spec, loaded here; server modes use the build-time forms in
   * `tool.serverModes`, so a server-only tool never loads a spec.
   */
  let { tool, initialMode, initialParams }: ToolUiProps = $props();
  const { locale } = getToolEnv();

  let setup = $state.raw<FormSetup | undefined>();
  let failed = $state(false);

  onMount(async () => {
    try {
      const needsSpec = tool.modes.some((mode) => mode.runsOn === 'browser');
      const load = Object.hasOwn(SPECS, tool.slug) ? SPECS[tool.slug] : undefined;
      if (needsSpec && !load) throw new Error(`no spec loader for ${tool.slug}`);
      setup = formSetup(tool, needsSpec && load ? await load() : undefined);
    } catch (error) {
      logWarning('FormTool', `the form of ${tool.slug} could not be built`, error);
      failed = true;
    }
  });
</script>

{#if setup}
  <FormView {tool} {setup} {initialMode} {initialParams} />
{:else if failed}
  <div class="alert alert-error alert-soft">{m.ui_load_failed({}, { locale })}</div>
{/if}
