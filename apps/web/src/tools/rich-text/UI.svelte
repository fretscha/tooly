<script lang="ts">
  import { onMount } from 'svelte';
  import { m } from '../../paraglide/messages.js';
  import OutputPane from '../../components/OutputPane.svelte';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { logWarning } from '../../lib/log.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import type { ToolUiProps } from '../types.ts';
  import {
    MAX_DOCUMENT_BLOCKS,
    MAX_DOCUMENT_DEPTH,
    MAX_DOCUMENT_TEXT,
    createEditor,
    type EditorCommand,
    type EditorHandle,
    type RefusalCause,
  } from './editor.ts';
  import './editor.css';

  /** The editor is a prop so tests hand in their own; the default is the real one. */
  let { tool, create = createEditor }: ToolUiProps & { create?: typeof createEditor } = $props();
  const { locale } = getToolEnv();

  // Above this the source pane stops updating: a copy of a megabyte of HTML per keystroke is what slows the page.
  const SOURCE_LIMIT = 200_000;

  const label = (command: EditorCommand): string => {
    const labels: Record<EditorCommand, () => string> = {
      bold: () => m.tool_rich_text_cmd_bold({}, { locale }),
      italic: () => m.tool_rich_text_cmd_italic({}, { locale }),
      strike: () => m.tool_rich_text_cmd_strike({}, { locale }),
      code: () => m.tool_rich_text_cmd_code({}, { locale }),
      heading1: () => m.tool_rich_text_cmd_heading1({}, { locale }),
      heading2: () => m.tool_rich_text_cmd_heading2({}, { locale }),
      heading3: () => m.tool_rich_text_cmd_heading3({}, { locale }),
      paragraph: () => m.tool_rich_text_cmd_paragraph({}, { locale }),
      bulletList: () => m.tool_rich_text_cmd_bulletList({}, { locale }),
      orderedList: () => m.tool_rich_text_cmd_orderedList({}, { locale }),
      blockquote: () => m.tool_rich_text_cmd_blockquote({}, { locale }),
      codeBlock: () => m.tool_rich_text_cmd_codeBlock({}, { locale }),
      horizontalRule: () => m.tool_rich_text_cmd_horizontalRule({}, { locale }),
      undo: () => m.tool_rich_text_cmd_undo({}, { locale }),
      redo: () => m.tool_rich_text_cmd_redo({}, { locale }),
    };
    return labels[command]();
  };

  // Marks and block types are toggles (aria-pressed); a rule has no state; undo and redo are available or not.
  const GROUPS: ReadonlyArray<{ kind: 'toggle' | 'action' | 'history'; commands: readonly EditorCommand[] }> = [
    { kind: 'toggle', commands: ['bold', 'italic', 'strike', 'code'] },
    {
      kind: 'toggle',
      commands: [
        'paragraph',
        'heading1',
        'heading2',
        'heading3',
        'bulletList',
        'orderedList',
        'blockquote',
        'codeBlock',
      ],
    },
    { kind: 'action', commands: ['horizontalRule'] },
    { kind: 'history', commands: ['undo', 'redo'] },
  ];
  const ALL = GROUPS.flatMap((group) => group.commands);

  let host: HTMLDivElement;
  let toolbar: HTMLDivElement;
  let handle: EditorHandle | undefined;
  let started = $state(false);
  let failed = $state(false);
  let source = $state('');
  let frozen = $state(false);
  // What the live region says, and why. It says the stop of the source once, when it happens, and a refusal; once a
  // refusal is cleared it falls silent rather than say the stop again (the pane itself still shows it is out of date).
  let notice = $state('');
  type NoticeKind = 'refused' | 'nesting' | 'frozen';
  let noticeKind: NoticeKind | undefined;
  // A notice repeated word for word is not announced again by a live region unless its node is new.
  let notices = $state(0);
  // Replaced only when something changed, so typing does not touch the toolbar's DOM.
  let states = $state.raw<Record<EditorCommand, boolean>>(
    Object.fromEntries(ALL.map((command) => [command, false])) as Record<EditorCommand, boolean>,
  );

  function refresh(): void {
    if (!handle) return;
    const next = Object.fromEntries(ALL.map((command) => [command, handle?.isActive(command) ?? false])) as Record<
      EditorCommand,
      boolean
    >;
    if (ALL.some((command) => next[command] !== states[command])) states = next;
  }

  function say(kind: NoticeKind, text: string): void {
    notice = text;
    noticeKind = kind;
    notices += 1;
  }

  function quiet(kind: NoticeKind): void {
    if (noticeKind !== kind) return;
    notice = '';
    noticeKind = undefined;
  }

  function changed(html: string): void {
    quiet('refused');
    quiet('nesting');
    if (html.length > SOURCE_LIMIT) {
      if (!frozen) say('frozen', m.tool_rich_text_frozen({ limit: SOURCE_LIMIT.toLocaleString(locale) }, { locale }));
      frozen = true;
      return;
    }
    frozen = false;
    quiet('frozen');
    source = html;
  }

  // A refused paste or drop is said every time: each is an action of its own. Typing at the cap is refused on every
  // keystroke (and Tab at the deepest level on every press), and saying it each time would talk over the user, so a
  // refused edit is said only when the region is not already saying it; an accepted change clears it, and the next
  // refusal is said again.
  function refusedChange(cause: RefusalCause): void {
    if (cause === 'nesting') {
      if (noticeKind !== 'nesting')
        say(
          'nesting',
          m.tool_rich_text_nesting_refused({ depth: MAX_DOCUMENT_DEPTH.toLocaleString(locale) }, { locale }),
        );
      return;
    }
    if (cause === 'edit' && noticeKind === 'refused') return;
    say(
      'refused',
      m.tool_rich_text_refused(
        { text: MAX_DOCUMENT_TEXT.toLocaleString(locale), blocks: MAX_DOCUMENT_BLOCKS.toLocaleString(locale) },
        { locale },
      ),
    );
  }

  function run(command: EditorCommand): void {
    // An unavailable undo or redo stays focusable (aria-disabled) and does nothing.
    if ((command === 'undo' || command === 'redo') && !states[command]) return;
    handle?.command(command);
  }

  onMount(() => {
    try {
      handle = create(host, changed, {
        label: m.tool_rich_text_editor({}, { locale }),
        describedBy: 'rich-text-hint',
        onState: refresh,
        onRefused: refusedChange,
        deferChange: () => frozen,
        // Tab keeps its place in the page's order; Escape is the way out of the text for a keyboard user in a list.
        onEscape: () => {
          toolbar.querySelector('button')?.focus();
        },
      });
      started = true;
      refresh();
    } catch (error) {
      logWarning('RichText', 'the editor could not be started', error);
      failed = true;
    }
    return () => {
      handle?.destroy();
      handle = undefined;
    };
  });

  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame slug="rich-text" {modes} mode="edit" onmodechange={() => undefined}>
  <p class="text-base-content/70 text-sm">
    {m.tool_rich_text_note(
      {
        text: MAX_DOCUMENT_TEXT.toLocaleString(locale),
        blocks: MAX_DOCUMENT_BLOCKS.toLocaleString(locale),
        depth: MAX_DOCUMENT_DEPTH.toLocaleString(locale),
      },
      { locale },
    )}
  </p>

  {#if failed}
    <p class="text-error" role="alert">{m.tool_rich_text_failed({}, { locale })}</p>
  {/if}

  <div class="rich-text flex min-w-0 flex-col gap-2" hidden={failed}>
    <div
      bind:this={toolbar}
      class="flex flex-wrap items-center gap-x-4 gap-y-1"
      role="toolbar"
      aria-label={m.tool_rich_text_toolbar({}, { locale })}
    >
      {#each GROUPS as group (group.commands[0])}
        <div class="join">
          {#each group.commands as command (command)}
            <button
              type="button"
              class="btn btn-sm join-item"
              class:btn-active={group.kind === 'toggle' && states[command]}
              aria-pressed={group.kind === 'toggle' ? states[command] : undefined}
              aria-disabled={group.kind === 'history' ? !states[command] : undefined}
              disabled={!started}
              data-command={command}
              onclick={() => {
                run(command);
              }}
            >
              {label(command)}
            </button>
          {/each}
        </div>
      {/each}
    </div>
    <div class="rich-text-editor" data-testid="rich-text-editor" bind:this={host}></div>
    <p id="rich-text-hint" class="text-base-content/70 text-xs">{m.tool_rich_text_hint({}, { locale })}</p>
    <!-- A live region of its own, present from the start so that what appears in it is announced; the tool frame's
         region is not reachable from here (the frame provides it to its children only). -->
    <p class="text-warning min-h-5 text-sm" role="status" aria-live="polite" data-testid="rich-text-status">
      {#key notices}<span>{notice}</span>{/key}
    </p>
  </div>

  <OutputPane
    id="rich-text-source"
    label={m.tool_rich_text_source({}, { locale })}
    text={source}
    filename="rich-text.html"
    stale={frozen}
  />
</ToolFrame>
