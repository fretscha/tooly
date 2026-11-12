<script lang="ts">
  interface Props {
    modes: ReadonlyArray<{ id: string; label: string }>;
    active: string;
    /** id of the tabpanel the tabs control. */
    panelId: string;
    label: string;
    onchange: (id: string) => void;
  }
  let { modes, active, panelId, label, onchange }: Props = $props();
  const buttons: HTMLButtonElement[] = $state([]);

  // Arrow keys move between tabs and activate them (automatic activation: switching a mode is cheap).
  function onkeydown(event: KeyboardEvent, index: number): void {
    const last = modes.length - 1;
    const next =
      event.key === 'ArrowRight'
        ? index === last
          ? 0
          : index + 1
        : event.key === 'ArrowLeft'
          ? index === 0
            ? last
            : index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : undefined;
    const target = next === undefined ? undefined : modes[next];
    if (next === undefined || !target) return;
    event.preventDefault();
    onchange(target.id);
    buttons[next]?.focus();
  }
</script>

<div role="tablist" aria-label={label} class="tabs tabs-box w-fit max-w-full flex-nowrap overflow-x-auto">
  {#each modes as mode, index (mode.id)}
    <button
      bind:this={buttons[index]}
      type="button"
      role="tab"
      id="{panelId}-tab-{mode.id}"
      class="tab whitespace-nowrap"
      class:tab-active={mode.id === active}
      aria-selected={mode.id === active}
      aria-controls={panelId}
      tabindex={mode.id === active ? 0 : -1}
      onclick={() => {
        onchange(mode.id);
      }}
      onkeydown={(event) => {
        onkeydown(event, index);
      }}
    >
      {mode.label}
    </button>
  {/each}
</div>
