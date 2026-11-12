import type { Component } from 'svelte';
import type { ToolUiProps } from './types.ts';

type ToolUiModule = { default: Component<ToolUiProps> };

/**
 * One lazily loaded chunk per tool UI. Only the loader island on a tool page imports this map, and it calls the
 * loader after the runtime config allowed the tool, so no other page (the home page included) loads a tool chunk.
 */
export const TOOL_UIS: Readonly<Record<string, () => Promise<ToolUiModule>>> = {
  codec: () => import('./codec/UI.svelte'),
  'dns-lookup': () => import('./dns-lookup/UI.svelte'),
  'file-base64': () => import('./file-base64/UI.svelte'),
  format: () => import('./format/UI.svelte'),
  id: () => import('./id/UI.svelte'),
  jwt: () => import('./jwt/UI.svelte'),
};
