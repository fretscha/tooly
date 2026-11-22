<script lang="ts">
  import { onMount } from 'svelte';
  import { m } from '../../paraglide/messages.js';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import type { ToolUiProps } from '../types.ts';
  import { readDevice, type DeviceSource, type DeviceValue } from './readDevice.ts';

  const realSource = (): DeviceSource => ({
    screen,
    window,
    navigator,
    timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  });

  const realOrientation = (): EventTarget | undefined => {
    try {
      return screen.orientation;
    } catch {
      return undefined;
    }
  };

  /** What the browser reports is a prop so tests hand in a fake device; the real one is the default. */
  let {
    tool,
    source = realSource,
    orientation,
  }: ToolUiProps & { source?: () => DeviceSource; orientation?: EventTarget | undefined } = $props();
  const { locale } = getToolEnv();

  // Read when the page opens, and again whenever the window or the screen orientation changes.
  // svelte-ignore state_referenced_locally
  let rows = $state.raw(readDevice(source()));
  const refresh = (): void => {
    rows = readDevice(source());
  };

  onMount(() => {
    const events = orientation ?? realOrientation();
    refresh();
    window.addEventListener('resize', refresh);
    events?.addEventListener('change', refresh);
    return () => {
      window.removeEventListener('resize', refresh);
      events?.removeEventListener('change', refresh);
    };
  });

  const labels: Record<string, () => string> = {
    'screen-size': () => m.tool_device_info_row_screen_size({}, { locale }),
    'available-size': () => m.tool_device_info_row_available_size({}, { locale }),
    'color-depth': () => m.tool_device_info_row_color_depth({}, { locale }),
    'viewport-size': () => m.tool_device_info_row_viewport_size({}, { locale }),
    'pixel-ratio': () => m.tool_device_info_row_pixel_ratio({}, { locale }),
    orientation: () => m.tool_device_info_row_orientation({}, { locale }),
    'user-agent': () => m.tool_device_info_row_user_agent({}, { locale }),
    language: () => m.tool_device_info_row_language({}, { locale }),
    languages: () => m.tool_device_info_row_languages({}, { locale }),
    platform: () => m.tool_device_info_row_platform({}, { locale }),
    vendor: () => m.tool_device_info_row_vendor({}, { locale }),
    'hardware-concurrency': () => m.tool_device_info_row_hardware_concurrency({}, { locale }),
    'device-memory': () => m.tool_device_info_row_device_memory({}, { locale }),
    'max-touch-points': () => m.tool_device_info_row_max_touch_points({}, { locale }),
    'cookies-enabled': () => m.tool_device_info_row_cookies_enabled({}, { locale }),
    online: () => m.tool_device_info_row_online({}, { locale }),
    'time-zone': () => m.tool_device_info_row_time_zone({}, { locale }),
  };
  const label = (id: string): string => labels[id]?.() ?? id;
  const shown = (value: DeviceValue): string => {
    if (typeof value === 'boolean')
      return value ? m.tool_device_info_yes({}, { locale }) : m.tool_device_info_no({}, { locale });
    return String(value);
  };

  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame slug="device-info" {modes} mode="show" onmodechange={() => undefined}>
  <div class="overflow-x-auto">
    <table class="table" aria-label={m.tool_device_info_table({}, { locale })}>
      <thead>
        <tr>
          <th scope="col">{m.tool_device_info_col_name({}, { locale })}</th>
          <th scope="col">{m.tool_device_info_col_value({}, { locale })}</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as row (row.id)}
          <tr>
            <th scope="row" class="whitespace-nowrap">{label(row.id)}</th>
            <td class="font-mono break-all">
              {#if row.value === null}
                <span aria-hidden="true">–</span>
                <span class="sr-only">{m.tool_device_info_unknown({}, { locale })}</span>
              {:else}
                {shown(row.value)}
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</ToolFrame>
