import type { FormModel } from '../lib/formModel.ts';
import type { ServerModeMeta } from '../lib/runMode.ts';

/** Plain, serialisable tool metadata computed at build time (lib/toolMeta.ts) and passed to the loader island. */
export interface ModeMeta {
  id: string;
  /** Localized. */
  title: string;
  runsOn: 'browser' | 'server';
}

/** Everything a server-side mode's UI needs, so the browser never loads that tool's manifest. */
export interface ServerModeInfo extends ServerModeMeta {
  title: string;
  api: boolean;
  secret: boolean;
  urlFields: string[];
  persistFields: string[];
  defaults: Record<string, unknown>;
  example: unknown;
  /** Allowed values of picklist fields (and of arrays of picklists), by field name. */
  options: Record<string, string[]>;
  /** The generic form of this mode (components/FormTool.svelte); absent for a tool with a custom UI. */
  form?: FormModel;
}

export interface ToolUiMeta {
  slug: string;
  /** Localized. */
  name: string;
  serverOnly: boolean;
  modes: ModeMeta[];
  serverModes: ServerModeInfo[];
  /** The tool's form labels in the page's locale (lib/i18n.ts formMessages), keyed by message key. */
  labels: Record<string, string>;
}

export interface ToolUiProps {
  tool: ToolUiMeta;
  /** The `mode` query parameter, if any (an alias redirect sets it). */
  initialMode: string | undefined;
  /** The page's query string at load time; each UI reads only its modes' urlFields from it. */
  initialParams: URLSearchParams;
}
