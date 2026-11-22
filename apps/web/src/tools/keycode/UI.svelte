<script lang="ts">
  import { onMount } from 'svelte';
  import { m } from '../../paraglide/messages.js';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import type { ToolUiProps } from '../types.ts';
  import { describeKey, type KeyDescription } from './describeKey.ts';

  /** The keyboard's event source is a prop so tests can hand it events; the page's window is the real one. */
  let { tool, target }: ToolUiProps & { target?: Pick<Window, 'addEventListener' | 'removeEventListener'> } = $props();
  const { locale } = getToolEnv();

  let last = $state.raw<KeyDescription | undefined>();
  // Only the first event of a press is announced: holding a key repeats keydown many times a second.
  let announced = $state('');

  const key = (value: string): string => (value === ' ' ? m.tool_keycode_space({}, { locale }) : value || '–');
  const location = (value: KeyDescription['location']): string => m[`tool_keycode_location_${value}`]({}, { locale });
  const modifier = (value: KeyDescription['modifiers'][number]): string =>
    m[`tool_keycode_modifier_${value}`]({}, { locale });

  // No preventDefault and no focus handling: the page only looks, so Tab, shortcuts and typing in the site search
  // box keep working. Keys typed in that box are shown too, because ignoring them would need to know what is a
  // field; showing them is harmless.
  function onkeydown(event: KeyboardEvent): void {
    const description = describeKey(event);
    last = description;
    if (!description.repeat) {
      announced = m.tool_keycode_announce({ key: key(description.key), code: description.code || '–' }, { locale });
    }
  }

  onMount(() => {
    const source = target ?? window;
    source.addEventListener('keydown', onkeydown as EventListener);
    return () => {
      source.removeEventListener('keydown', onkeydown as EventListener);
    };
  });

  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame slug="keycode" {modes} mode="watch" onmodechange={() => undefined}>
  {#if last}
    <div class="overflow-x-auto">
      <table class="table font-mono" aria-label={m.tool_keycode_last({}, { locale })}>
        <tbody>
          <tr>
            <th scope="row">{m.tool_keycode_row_key({}, { locale })}</th>
            <td>{key(last.key)}</td>
          </tr>
          <tr>
            <th scope="row">{m.tool_keycode_row_code({}, { locale })}</th>
            <td>{last.code || '–'}</td>
          </tr>
          <tr>
            <th scope="row">{m.tool_keycode_row_keycode({}, { locale })}</th>
            <td>{last.keyCode}</td>
          </tr>
          <tr>
            <th scope="row">{m.tool_keycode_row_location({}, { locale })}</th>
            <td>{location(last.location)}</td>
          </tr>
          <tr>
            <th scope="row">{m.tool_keycode_row_modifiers({}, { locale })}</th>
            <td>
              {last.modifiers.length > 0
                ? last.modifiers.map(modifier).join(', ')
                : m.tool_keycode_none({}, { locale })}
            </td>
          </tr>
          <tr>
            <th scope="row">{m.tool_keycode_row_repeat({}, { locale })}</th>
            <td>{last.repeat ? m.tool_device_info_yes({}, { locale }) : m.tool_device_info_no({}, { locale })}</td>
          </tr>
        </tbody>
      </table>
    </div>
  {:else}
    <p class="text-base-content/70 text-center">{m.tool_keycode_prompt({}, { locale })}</p>
  {/if}
  <p class="sr-only" role="status" aria-live="polite" data-testid="keycode-announcement">{announced}</p>
</ToolFrame>
