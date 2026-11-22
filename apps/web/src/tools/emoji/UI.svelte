<script lang="ts">
  import { onMount } from 'svelte';
  import { m } from '../../paraglide/messages.js';
  import TextInput from '../../components/TextInput.svelte';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { logWarning } from '../../lib/log.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import type { ToolUiProps } from '../types.ts';
  import { loadEmoji } from './data.ts';
  import { codePoints, searchEmoji, type Emoji } from './search.ts';

  /** The data and the clipboard are props so tests hand in their own; the defaults are the real ones. */
  let {
    tool,
    load = loadEmoji,
    writeText = (text: string) => navigator.clipboard.writeText(text),
  }: ToolUiProps & { load?: () => Promise<readonly Emoji[]>; writeText?: (text: string) => Promise<void> } = $props();
  const { locale } = getToolEnv();

  const MAX_QUERY = 100;

  let all = $state.raw<readonly Emoji[] | undefined>();
  let failed = $state(false);
  let query = $state('');
  // A second copy of the same emoji produces identical text, which a live region does not announce again; a new node
  // per copy does.
  let copies = $state(0);
  let message = $state('');

  const groupLabel = (slug: string): string => {
    const labels: Record<string, () => string> = {
      smileys_emotion: () => m.tool_emoji_group_smileys_emotion({}, { locale }),
      people_body: () => m.tool_emoji_group_people_body({}, { locale }),
      animals_nature: () => m.tool_emoji_group_animals_nature({}, { locale }),
      food_drink: () => m.tool_emoji_group_food_drink({}, { locale }),
      travel_places: () => m.tool_emoji_group_travel_places({}, { locale }),
      activities: () => m.tool_emoji_group_activities({}, { locale }),
      objects: () => m.tool_emoji_group_objects({}, { locale }),
      symbols: () => m.tool_emoji_group_symbols({}, { locale }),
      flags: () => m.tool_emoji_group_flags({}, { locale }),
    };
    return labels[slug]?.() ?? slug;
  };

  // The data arrives ordered by group, so each group is a run of the filtered list.
  const groups = $derived.by(() => {
    const runs: Array<{ slug: string; label: string; emoji: Emoji[] }> = [];
    for (const entry of searchEmoji(all ?? [], query)) {
      const last = runs.at(-1);
      if (last?.slug === entry.group) last.emoji.push(entry);
      else runs.push({ slug: entry.group, label: groupLabel(entry.group), emoji: [entry] });
    }
    return runs;
  });

  onMount(() => {
    load().then(
      (loaded) => {
        all = loaded;
      },
      (error: unknown) => {
        logWarning('EmojiPicker', 'the emoji data could not be loaded', error);
        failed = true;
      },
    );
  });

  async function copy(entry: Emoji): Promise<void> {
    try {
      await writeText(entry.emoji);
      message = m.tool_emoji_copied({ name: entry.name, codePoints: codePoints(entry.emoji) }, { locale });
    } catch (error) {
      logWarning('EmojiPicker', 'clipboard write failed', error);
      message = m.ui_copy_failed({}, { locale });
    }
    copies += 1;
  }

  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame slug="emoji" {modes} mode="search" onmodechange={() => undefined}>
  <TextInput
    id="emoji-search"
    label={m.tool_emoji_search_label({}, { locale })}
    bind:value={query}
    multiline={false}
    maxlength={MAX_QUERY}
    hint={m.tool_emoji_names_note({}, { locale })}
  />
  <p class="min-h-6 text-sm" role="status" aria-live="polite" data-testid="emoji-status">
    {#key copies}<span>{message}</span>{/key}
  </p>
  {#if failed}
    <p class="text-error" role="alert">{m.tool_emoji_load_failed({}, { locale })}</p>
  {:else if all === undefined}
    <p class="text-base-content/70" role="status">{m.tool_emoji_loading({}, { locale })}</p>
  {:else if groups.length === 0}
    <p class="text-base-content/70">{m.tool_emoji_none({}, { locale })}</p>
  {:else}
    {#each groups as group (group.slug)}
      <section aria-labelledby="emoji-group-{group.slug}" class="flex flex-col gap-2">
        <h2 id="emoji-group-{group.slug}" class="text-lg font-semibold">{group.label}</h2>
        <div class="flex flex-wrap gap-1">
          {#each group.emoji as entry (entry.slug)}
            <!-- The glyph is hidden so a screen reader says the name once, not the glyph's own description too. -->
            <button
              type="button"
              class="btn btn-ghost btn-square text-2xl"
              aria-label={entry.name}
              title={entry.name}
              onclick={() => copy(entry)}
            >
              <span aria-hidden="true">{entry.emoji}</span>
            </button>
          {/each}
        </div>
      </section>
    {/each}
  {/if}
</ToolFrame>
