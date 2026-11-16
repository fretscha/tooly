// Erasable TypeScript without imports. The generated code avoids long lines that depend on the slug length, so
// Prettier leaves it alone for every valid slug (the import aliases below exist for that reason).

export interface TemplateVars {
  slug: string;
  /**
   * camelCase of the slug; the core function is named after it, the spec after it plus "Spec" and the manifest plus
   * "Tool".
   */
  ident: string;
  /** Human readable, e.g. "Tmp check". */
  name: string;
  /** The slug with underscores, as used in Paraglide message keys. */
  messageId: string;
  category: string;
}

interface TemplateSet {
  core(vars: TemplateVars): string;
  coreTest(vars: TemplateVars): string;
  schema(vars: TemplateVars): string;
  tool(vars: TemplateVars): string;
  toolTest(vars: TemplateVars): string;
  ui(vars: TemplateVars): string;
  uiTest(vars: TemplateVars): string;
  messages(vars: TemplateVars): Record<string, string>;
}

const fill = (template: string, vars: TemplateVars): string =>
  template
    .replaceAll('__SLUG__', vars.slug)
    .replaceAll('__IDENT__', vars.ident)
    .replaceAll('__NAME__', vars.name)
    .replaceAll('__MSG__', vars.messageId)
    .replaceAll('__CATEGORY__', vars.category);

const core = String.raw`import { ToolError } from '../errors.ts';

const MAX_LENGTH = 1_000_000;
const TOO_LONG = 'The input is too long.';

/** Placeholder behaviour: replace it with the real logic, one failing test at a time. */
export function __IDENT__(text: string): string {
  if (text.length > MAX_LENGTH) {
    throw new ToolError('input-too-long', TOO_LONG, { field: 'text' });
  }
  return text;
}
`;

const coreTest = String.raw`import { describe, expect, it } from 'vitest';
import { __IDENT__ } from './__SLUG__.ts';

describe('__IDENT__', () => {
  // Fails on purpose: a tool without a real test must not be mergeable. Replace this with the first behaviour
  // you want, see it fail for the right reason, then implement it.
  it('replace me: describe the behaviour of this tool', () => {
    expect(__IDENT__('example'), 'replace me with a real assertion').toBe('replace me');
  });
});
`;

const toolTest = String.raw`import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { __IDENT__Tool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('__SLUG__ manifest', () => {
  it('passes registry validation', () => {
    expect(() => createRegistry([tool])).not.toThrow();
  });

  it.each(cases)('%s example parses and runs', async (_id, mode) => {
    const parsed = v.parse(mode.input, mode.example);
    const result = await mode.run(parsed, createFixedDeps());
    expect(() => v.parse(mode.output, result)).not.toThrow();
  });

  it.each(cases)('%s rejects input that is not an object', (_id, mode) => {
    expect(v.safeParse(mode.input, 'not an object').success).toBe(false);
  });
});
`;

const schemaBody = (runsOn: 'browser' | 'server', note: string): string => String.raw`import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

export const runModeSpec = defineModeSpec({
  id: 'run',
  title: 'Run',
  input: v.object({ text: v.pipe(v.string(), v.maxLength(1_000_000)) }),
  output: v.object({ text: v.string() }),
${note}  runsOn: '${runsOn}',
  example: { text: 'hello' },
});

export const __IDENT__Spec = defineToolSpec({
  slug: '__SLUG__',
  name: '__NAME__',
  description: 'TODO: describe what __NAME__ does in one sentence.',
  category: '__CATEGORY__',
  keywords: ['__SLUG__'],
  aliases: [],
  modes: [runModeSpec],
});
`;

const toolBody = String.raw`import { __IDENT__ as transform } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { __IDENT__Spec as spec, runModeSpec } from './schema.ts';

const run = withRun(runModeSpec, ({ text }) => ({ text: transform(text) }));

export const __IDENT__Tool = implementTool(spec, [run]);
`;

const browserUi = String.raw`<script lang="ts">
  import { __IDENT__Spec as spec } from '@tooly/tools/specs/__SLUG__';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import OutputPane from '../../components/OutputPane.svelte';
  import TextInput from '../../components/TextInput.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { bannerErrorText, fieldErrorText } from '../../lib/errorText.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { createToolRun } from '../../lib/toolRun.svelte.ts';
  import { createToolSession } from '../../lib/toolSession.svelte.ts';
  import type { ToolUiProps } from '../types.ts';

  let { tool, initialMode, initialParams }: ToolUiProps = $props();
  const { locale } = getToolEnv();
  // The session reads the URL and storage once, when the UI mounts.
  // svelte-ignore state_referenced_locally
  const session = createToolSession(spec, initialMode, initialParams);

  let text = $state('');

  const run = createToolRun((job: { mode: string; input: { text: string } }) =>
    runMode(spec, spec.modes.find((mode) => mode.id === job.mode) ?? session.modeSpec, job.input),
  );

  $effect(() => {
    const input = { text };
    session.sync(input);
    if (text === '') run.reset();
    else run.schedule({ mode: session.mode, input });
  });

  const outputText = $derived(
    typeof run.output === 'object' && run.output !== null ? String((run.output as { text: unknown }).text) : '',
  );
  const banner = $derived(bannerErrorText(run.error, ['text'], locale));
  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame
  slug="__SLUG__"
  {modes}
  mode={session.mode}
  onmodechange={(id: string) => {
    session.mode = id;
  }}
  status={banner}
>
  <div class="grid min-w-0 gap-4 lg:grid-cols-2">
    <TextInput
      id="__SLUG__-text"
      label={m.ui_input({}, { locale })}
      bind:value={text}
      showCount
      error={fieldErrorText(run.error, 'text', locale)}
    />
    <OutputPane
      id="__SLUG__-output"
      label={m.ui_output({}, { locale })}
      text={outputText}
      filename="output.txt"
      stale={run.stale}
    />
  </div>
  {#if run.pending}<span class="text-base-content/60 text-sm">{m.ui_working({}, { locale })}</span>{/if}
  <ToolErrorBanner message={banner} />
  <ApiExample toolSlug="__SLUG__" mode={session.modeSpec} />
</ToolFrame>
`;

const serverUi = String.raw`<script lang="ts">
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import OutputPane from '../../components/OutputPane.svelte';
  import ServerBadge from '../../components/ServerBadge.svelte';
  import TextInput from '../../components/TextInput.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { bannerErrorText, fieldErrorText } from '../../lib/errorText.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { failure } from '../../lib/runResult.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { createToolRun } from '../../lib/toolRun.svelte.ts';
  import type { ToolUiProps } from '../types.ts';

  /**
   * Server-side tool: this UI works from the build-time metadata in tool.serverModes and never imports the spec,
   * the manifest or the core package, so the tool's implementation stays out of the browser bundle. Validation
   * happens on the server; the call runs on submit only.
   */
  let { tool }: ToolUiProps = $props();
  const { locale } = getToolEnv();
  // svelte-ignore state_referenced_locally
  const meta = tool.serverModes.find((mode) => mode.id === 'run');
  // Looked up here so a long slug cannot make a template line wrap differently from what Prettier expects.
  const serverNote = m.tool___MSG___server_note({}, { locale });
  const submitLabel = m.tool___MSG___submit({}, { locale });

  let text = $state('');

  const run = createToolRun((input: { text: string }) =>
    meta ? runMode({ slug: tool.slug }, meta, input) : Promise.resolve(failure('internal', 'missing mode')),
  );

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    void run.now({ text });
  }

  const outputText = $derived(
    typeof run.output === 'object' && run.output !== null ? String((run.output as { text: unknown }).text) : '',
  );
  const banner = $derived(bannerErrorText(run.error, ['text'], locale));
  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame slug={tool.slug} {modes} mode="run" onmodechange={() => undefined} status={banner}>
  <div class="flex flex-wrap items-center gap-2 text-sm">
    <ServerBadge label={m.tool_runs_on_server({}, { locale })} hint={m.tool_runs_on_server_hint({}, { locale })} />
    <span class="text-base-content/70">{serverNote}</span>
  </div>
  <form class="grid min-w-0 gap-4 lg:grid-cols-2" onsubmit={submit} novalidate>
    <TextInput
      id="__SLUG__-text"
      label={m.ui_input({}, { locale })}
      bind:value={text}
      showCount
      error={fieldErrorText(run.error, 'text', locale)}
    />
    <OutputPane
      id="__SLUG__-output"
      label={m.ui_output({}, { locale })}
      text={outputText}
      filename="output.txt"
      stale={run.stale}
    />
    <div class="flex items-center gap-3">
      <button type="submit" class="btn btn-primary" disabled={run.pending}>{submitLabel}</button>
      {#if run.pending}<span class="loading loading-spinner loading-sm" aria-hidden="true"></span>{/if}
    </div>
  </form>
  <ToolErrorBanner message={banner} />
  {#if meta}<ApiExample toolSlug={tool.slug} mode={meta} />{/if}
</ToolFrame>
`;

const browserUiTest = String.raw`import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import UI from './UI.svelte';

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/__SLUG__');
});

describe('__NAME__ UI', () => {
  it('shows the output for the typed input', async () => {
    const props = uiProps('__SLUG__');
    render(UI, { props, context: toolContextEntries() });
    await fireEvent.input(screen.getByLabelText('Input'), { target: { value: 'hi' } });
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('Output').value).toBe('hi');
    });
  });
});
`;

const serverUiTest = String.raw`import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import UI from './UI.svelte';

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/__SLUG__');
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('__NAME__ UI', () => {
  it('posts once on submit and shows the output', async () => {
    const answer = new Response(JSON.stringify({ text: 'hi' }), { headers: { 'content-type': 'application/json' } });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(answer);
    const props = uiProps('__SLUG__');
    render(UI, { props, context: toolContextEntries({ serverTools: true }) });
    await fireEvent.input(screen.getByLabelText('Input'), { target: { value: 'hi' } });
    expect(fetchSpy).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('Output').value).toBe('hi');
    });
    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('/internal/tools/__SLUG__/run');
  });
});
`;

const baseMessages = (vars: TemplateVars): Record<string, string> => ({
  [`tool_${vars.messageId}_name`]: vars.name,
  [`tool_${vars.messageId}_description`]: `TODO: describe what ${vars.name} does in one sentence.`,
  [`tool_${vars.messageId}_mode_run`]: 'Run',
});

/** A form tool's texts: its name and mode, and the labels of the placeholder mode's `text` field and output. */
const formMessages = (vars: TemplateVars): Record<string, string> => ({
  ...baseMessages(vars),
  [`tool_${vars.messageId}_field_text`]: 'Text',
  [`tool_${vars.messageId}_out_text`]: 'Result',
});

export const templates: {
  browser: TemplateSet;
  server: TemplateSet;
  formMessages: (vars: TemplateVars) => Record<string, string>;
} = {
  formMessages,
  browser: {
    core: (vars) => fill(core, vars),
    coreTest: (vars) => fill(coreTest, vars),
    schema: (vars) => fill(schemaBody('browser', ''), vars),
    tool: (vars) => fill(toolBody, vars),
    toolTest: (vars) => fill(toolTest, vars),
    ui: (vars) => fill(browserUi, vars),
    uiTest: (vars) => fill(browserUiTest, vars),
    messages: baseMessages,
  },
  server: {
    core: (vars) => fill(core, vars),
    coreTest: (vars) => fill(coreTest, vars),
    schema: (vars) =>
      fill(
        schemaBody(
          'server',
          '  // Server modes receive their input over HTTP. Any network access must go through the guarded connect\n  // helpers of the server (see docs/security-model.md), never fetch or net directly.\n',
        ),
        vars,
      ),
    tool: (vars) => fill(toolBody, vars),
    toolTest: (vars) => fill(toolTest, vars),
    ui: (vars) => fill(serverUi, vars),
    uiTest: (vars) => fill(serverUiTest, vars),
    messages: (vars) => ({
      ...baseMessages(vars),
      [`tool_${vars.messageId}_server_note`]: `${vars.name} runs on this server, which receives the text you enter.`,
      [`tool_${vars.messageId}_submit`]: 'Run',
    }),
  },
};
