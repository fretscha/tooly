<script lang="ts">
  import * as v from 'valibot';
  import { onMount } from 'svelte';
  import { isToolVisible } from '../lib/catalog.ts';
  import { DEFAULT_CONFIG, loadPublicConfig, type PublicConfig } from '../lib/config.ts';
  import { logWarning } from '../lib/log.ts';
  import { createSearch, type SearchEntry } from '../lib/search.ts';
  import Icon from './Icon.svelte';

  interface Labels {
    label: string;
    placeholder: string;
    hint: string;
    /** Contains "{count}". */
    resultsCount: string;
    oneResult: string;
    noResults: string;
    loading: string;
    unavailable: string;
  }
  interface Props {
    /** Base-absolute URL of this locale's search.json, built at build time. */
    indexUrl: string;
    /** Base-absolute prefix of tool pages in this locale, ending with "/". */
    hrefBase: string;
    labels: Labels;
  }
  let { indexUrl, hrefBase, labels }: Props = $props();

  const EntrySchema = v.object({
    slug: v.string(),
    name: v.string(),
    description: v.string(),
    category: v.string(),
    keywords: v.array(v.string()),
    modes: v.array(v.string()),
    aliases: v.array(v.string()),
    serverOnly: v.boolean(),
  });

  let query = $state('');
  let active = $state(-1);
  let phase = $state<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  let search = $state.raw<(q: string) => SearchEntry[]>(() => []);
  let config = $state.raw<PublicConfig>(DEFAULT_CONFIG);
  let input: HTMLInputElement | undefined = $state();

  const results = $derived(search(query).filter((entry) => isToolVisible(entry, config)));
  const open = $derived(query.trim() !== '' && phase === 'ready');
  const announcement = $derived.by(() => {
    if (query.trim() === '') return '';
    if (phase === 'loading') return labels.loading;
    if (phase === 'failed') return labels.unavailable;
    if (phase !== 'ready') return '';
    if (results.length === 0) return labels.noResults;
    return results.length === 1 ? labels.oneResult : labels.resultsCount.replace('{count}', String(results.length));
  });

  let loading: Promise<void> | undefined;
  function ensureIndex(): Promise<void> {
    loading ??= (async () => {
      phase = 'loading';
      try {
        const [response, loadedConfig] = await Promise.all([
          fetch(indexUrl, { credentials: 'same-origin', mode: 'same-origin', redirect: 'error' }),
          loadPublicConfig(),
        ]);
        if (!response.ok) throw new Error(`search index answered ${String(response.status)}`);
        const entries = v.parse(v.array(EntrySchema), await response.json());
        config = loadedConfig;
        search = createSearch(entries);
        phase = 'ready';
      } catch (error) {
        logWarning('Search', 'the search index could not be loaded', error);
        phase = 'failed';
      }
    })();
    return loading;
  }

  function hrefOf(entry: SearchEntry): string {
    return `${hrefBase}${entry.slug}`;
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' && results.length > 0) {
      event.preventDefault();
      active = (active + 1) % results.length;
    } else if (event.key === 'ArrowUp' && results.length > 0) {
      event.preventDefault();
      active = active <= 0 ? results.length - 1 : active - 1;
    } else if (event.key === 'Enter') {
      const target = results[active] ?? (results.length > 0 ? results[0] : undefined);
      if (target) {
        event.preventDefault();
        window.location.assign(hrefOf(target));
      }
    } else if (event.key === 'Escape') {
      if (query === '') input?.blur();
      query = '';
      active = -1;
    }
  }

  function isTyping(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
  }

  onMount(() => {
    // "/" focuses search from anywhere on the page, unless the user is typing in another field.
    const onGlobalKey = (event: KeyboardEvent): void => {
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping(event.target)) {
        event.preventDefault();
        input?.focus();
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    // The island hydrates when the browser is idle; loading the index right away keeps the first query instant.
    void ensureIndex();
    return () => {
      window.removeEventListener('keydown', onGlobalKey);
    };
  });
</script>

<div class="relative w-full max-w-xl">
  <label for="tool-search" class="sr-only">{labels.label}</label>
  <div class="input input-lg w-full">
    <Icon name="search" class="size-5 opacity-60" />
    <input
      bind:this={input}
      bind:value={query}
      id="tool-search"
      type="search"
      class="grow"
      placeholder={labels.placeholder}
      autocomplete="off"
      spellcheck="false"
      maxlength="200"
      role="combobox"
      aria-expanded={open}
      aria-controls="tool-search-results"
      aria-autocomplete="list"
      aria-describedby="tool-search-hint"
      aria-activedescendant={open && active >= 0 ? `tool-search-option-${String(active)}` : undefined}
      onfocus={() => void ensureIndex()}
      oninput={() => (active = -1)}
      onkeydown={onKeydown}
    />
  </div>
  <p id="tool-search-hint" class="sr-only">{labels.hint}</p>

  <ul
    id="tool-search-results"
    role="listbox"
    aria-label={labels.label}
    class="menu bg-base-100 rounded-box border-base-300 absolute z-20 mt-2 w-full border p-2 shadow-lg"
    class:hidden={!open || results.length === 0}
  >
    {#each results as entry, index (entry.slug)}
      <li role="option" id={`tool-search-option-${String(index)}`} aria-selected={index === active}>
        <a href={hrefOf(entry)} class:menu-active={index === active} tabindex="-1">
          <span class="flex flex-col items-start">
            <span class="font-medium">{entry.name}</span>
            <span class="text-xs text-base-content/70">{entry.category}</span>
          </span>
        </a>
      </li>
    {/each}
  </ul>

  <p class="mt-2 min-h-5 text-sm text-base-content/70" aria-live="polite" aria-atomic="true">{announcement}</p>
</div>
