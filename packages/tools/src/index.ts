import type { ToolDef } from './contract.ts';
import { createRegistry } from './registry.ts';

export * from './contract.ts';
export * from './deps.ts';
export * from './registry.ts';

// One line per tool: add the imported manifest here.
const tools: ToolDef[] = [];

export const registry = createRegistry(tools);
