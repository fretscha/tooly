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
  // The text of a second press of the same key is identical, and Svelte skips a write that changes nothing, so a
  // screen reader would stay silent; a new node per press makes every press an announcement.
  let presses = $state(0);

  const key = (value: string): string => (value === ' ' ? m.tool_keycode_space({}, { locale }) : value || '–');
  const location = (value: KeyDescription['location']): string => m[`tool_keycode_location_${value}`]({}, { locale });
  const modifier = (value: KeyDescription['modifiers'][number]): string =>
    m[`tool_keycode_modifier_${value}`]({}, { locale });

  const EDITABLE = '[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]';

  // Text typed into a field is not the page's to mirror, and a screen reader already speaks it from the field.
  function inField(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLElement && target.isContentEditable) ||
      target.closest(EDITABLE) !== null
    );
  }

  // No preventDefault and no focus handling: the page only looks, so Tab and shortcuts keep working.
  function onkeydown(event: KeyboardEvent): void {
    if (inField(event.target)) return;
    const description = describeKey(event);
    last = description;
    if (!description.repeat) {
      announced = m.tool_keycode_announce({ key: key(description.key), code: description.code || '–' }, { locale });
      presses += 1;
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
        <thead>
          <tr>
            <th scope="col">{m.tool_keycode_col_name({}, { locale })}</th>
            <th scope="col">{m.tool_keycode_col_value({}, { locale })}</th>
          </tr>
        </thead>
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
            <td>{last.repeat ? m.tool_keycode_yes({}, { locale }) : m.tool_keycode_no({}, { locale })}</td>
          </tr>
        </tbody>
      </table>
    </div>
  {:else}
    <p class="text-base-content/70 text-center">{m.tool_keycode_prompt({}, { locale })}</p>
  {/if}
  <p class="sr-only" role="status" aria-live="polite" data-testid="keycode-announcement">
    {#key presses}<span>{announced}</span>{/key}
  </p>
</ToolFrame>
