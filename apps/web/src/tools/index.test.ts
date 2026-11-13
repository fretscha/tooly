import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import FormTool from '../components/FormTool.svelte';
import { loadToolUi, TOOL_UIS } from './index.ts';
import CodecUI from './codec/UI.svelte';

describe('loadToolUi', () => {
  it("loads a tool's own UI when it has one", async () => {
    expect((await loadToolUi('codec')).default).toBe(CodecUI);
  });

  it('loads the generic form for every other tool', async () => {
    expect((await loadToolUi('sql-format')).default).toBe(FormTool);
    expect((await loadToolUi('constructor')).default).toBe(FormTool);
  });
});

describe('TOOL_UIS', () => {
  it('lists exactly the tools with a UI.svelte, the rule the e2e smoke spec uses to pick a driver', () => {
    const withUi = readdirSync(import.meta.dirname, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(`${import.meta.dirname}/${entry.name}/UI.svelte`))
      .map((entry) => entry.name);
    expect(Object.keys(TOOL_UIS).sort()).toEqual(withUi.sort());
  });
});
