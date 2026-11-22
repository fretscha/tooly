import type { Component } from 'svelte';
import type { ToolUiProps } from './types.ts';

type ToolUiModule = { default: Component<ToolUiProps> };

/**
 * One lazily loaded chunk per tool UI. Only the loader island on a tool page imports this map, and it calls the
 * loader after the runtime config allowed the tool, so no other page (the home page included) loads a tool chunk.
 */
export const TOOL_UIS: Readonly<Record<string, () => Promise<ToolUiModule>>> = {
  benchmark: () => import('./benchmark/UI.svelte'),
  camera: () => import('./camera/UI.svelte'),
  codec: () => import('./codec/UI.svelte'),
  'device-info': () => import('./device-info/UI.svelte'),
  diff: () => import('./diff/UI.svelte'),
  'dns-lookup': () => import('./dns-lookup/UI.svelte'),
  emoji: () => import('./emoji/UI.svelte'),
  'file-base64': () => import('./file-base64/UI.svelte'),
  format: () => import('./format/UI.svelte'),
  'git-cheat-sheet': () => import('./git-cheat-sheet/UI.svelte'),
  'http-status': () => import('./http-status/UI.svelte'),
  id: () => import('./id/UI.svelte'),
  jwt: () => import('./jwt/UI.svelte'),
  keycode: () => import('./keycode/UI.svelte'),
  otp: () => import('./otp/UI.svelte'),
  regex: () => import('./regex/UI.svelte'),
  'rich-text': () => import('./rich-text/UI.svelte'),
  stopwatch: () => import('./stopwatch/UI.svelte'),
};

/**
 * The UI chunk of a tool: its own when TOOL_UIS lists one, else the generic form built from its mode schemas. The
 * form is one shared lazy chunk, loaded like a tool UI, after the runtime config allowed the tool.
 */
export function loadToolUi(slug: string): Promise<ToolUiModule> {
  const custom = Object.hasOwn(TOOL_UIS, slug) ? TOOL_UIS[slug] : undefined;
  return custom ? custom() : import('../components/FormTool.svelte');
}
