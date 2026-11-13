import type { ModeSpec, ToolSpec } from '@tooly/tools/contract';
import { onDestroy } from 'svelte';
import { createSettingsWriter, resolveInitialState } from './toolState.ts';
import { writeUrlState } from './urlState.ts';

export interface ToolSession {
  /** The active mode id (rune state). */
  mode: string;
  readonly modeSpec: ModeSpec;
  /** Initial values of a mode's fields: persisted settings overridden by the URL. Validated, may be partial. */
  initial(modeId: string): Record<string, unknown>;
  /** Mirrors the current input to the URL (urlFields only) and to storage (persistFields only, debounced). */
  sync(input: Record<string, unknown>): void;
}

/** Shared start-up and sync logic of the browser-side tool UIs; the rules live in urlState.ts and toolState.ts. */
export function createToolSession(
  tool: Pick<ToolSpec, 'slug' | 'modes'>,
  initialMode: string | undefined,
  params: URLSearchParams,
): ToolSession {
  // A one-off copy read once at start-up; it is never rendered, so Svelte's reactive variant adds nothing.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const query = new URLSearchParams(params);
  if (initialMode !== undefined) query.set('mode', initialMode);
  const start = resolveInitialState(tool, query);
  const writeSettings = createSettingsWriter(tool);
  // Called during component initialisation, so the last change is saved when the UI goes away.
  onDestroy(() => {
    writeSettings.flush();
  });
  const first = tool.modes[0];
  let mode = $state(start.mode);
  const findMode = (id: string): ModeSpec => tool.modes.find((m) => m.id === id) ?? (first as ModeSpec);

  return {
    get mode() {
      return mode;
    },
    set mode(id: string) {
      if (tool.modes.some((m) => m.id === id)) mode = id;
    },
    get modeSpec() {
      return findMode(mode);
    },
    initial: (modeId) => ({ ...start.fields[modeId] }),
    sync(input) {
      const current = findMode(mode);
      writeUrlState(current, input, first ? { firstModeId: first.id } : {});
      writeSettings(current.id, input);
    },
  };
}
