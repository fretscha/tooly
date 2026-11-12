import * as v from 'valibot';
import type { ModeDef, ToolDef } from './contract.ts';

export interface Registry {
  tools: readonly ToolDef[];
  getTool(slug: string): ToolDef | undefined;
  getMode(toolSlug: string, modeId: string): { tool: ToolDef; mode: ModeDef } | undefined;
  resolveAlias(slug: string): { tool: ToolDef; mode: ModeDef; params: Record<string, string> } | undefined;
  /** Modes with api !== false. */
  apiModes(): Array<{ tool: ToolDef; mode: ModeDef }>;
}

const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function assertKebab(kind: string, value: string): void {
  if (!KEBAB_CASE.test(value)) {
    throw new Error(`${kind} "${value}" must be kebab-case`);
  }
}

function validateMode(tool: ToolDef, mode: ModeDef): void {
  const where = `${tool.slug}/${mode.id}`;
  assertKebab('mode id', mode.id);
  if (!v.safeParse(mode.input, mode.example).success) {
    throw new Error(`${where}: example ${JSON.stringify(mode.example)} does not match input schema`);
  }
  if (mode.secret && mode.urlFields && mode.urlFields.length > 0) {
    throw new Error(`secret mode ${where} must not declare urlFields`);
  }
  if (mode.secret && mode.persistFields && mode.persistFields.length > 0) {
    throw new Error(`secret mode ${where} must not declare persistFields`);
  }
}

/** Validates every manifest at construction so a bad one fails the build and never reaches users. */
export function createRegistry(tools: ToolDef[]): Registry {
  const byTool = new Map<string, ToolDef>();
  const aliases = new Map<string, { tool: ToolDef; mode: ModeDef; params: Record<string, string> }>();

  for (const tool of tools) {
    assertKebab('tool slug', tool.slug);
    if (byTool.has(tool.slug)) {
      throw new Error(`duplicate tool slug "${tool.slug}"`);
    }
    byTool.set(tool.slug, tool);
  }

  for (const tool of tools) {
    const modes = new Map<string, ModeDef>();
    for (const mode of tool.modes) {
      validateMode(tool, mode);
      if (modes.has(mode.id)) {
        throw new Error(`${tool.slug}: duplicate mode id "${mode.id}"`);
      }
      modes.set(mode.id, mode);
    }
    for (const alias of tool.aliases) {
      assertKebab('alias slug', alias.slug);
      if (byTool.has(alias.slug)) {
        throw new Error(`alias "${alias.slug}" collides with a tool slug`);
      }
      if (aliases.has(alias.slug)) {
        throw new Error(`duplicate alias slug "${alias.slug}"`);
      }
      const mode = modes.get(alias.mode);
      if (!mode) {
        throw new Error(`alias "${alias.slug}" in ${tool.slug} points to unknown mode "${alias.mode}"`);
      }
      aliases.set(alias.slug, { tool, mode, params: alias.params ?? {} });
    }
  }

  return {
    tools,
    getTool: (slug) => byTool.get(slug),
    getMode(toolSlug, modeId) {
      const tool = byTool.get(toolSlug);
      const mode = tool?.modes.find((m) => m.id === modeId);
      return tool && mode ? { tool, mode } : undefined;
    },
    resolveAlias: (slug) => aliases.get(slug),
    apiModes: () => tools.flatMap((tool) => tool.modes.filter((m) => m.api !== false).map((mode) => ({ tool, mode }))),
  };
}
