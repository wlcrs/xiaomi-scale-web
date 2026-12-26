<script lang="ts">
  import type { ByteSlice } from "./core/traffic-analyzer.ts";

  let { hex, slices }: { hex: string; slices: ByteSlice[] } = $props();

  let selected = $state<number | null>(null);

  function toggle(index: number) {
    selected = selected === index ? null : index;
  }
</script>

{#if slices.length}
  <div class={["byte-stream", { "has-selection": selected !== null }]}>
    {#each slices as s, i}
      <button
        type="button"
        class={["byte-chunk", `slice-c${i % 6}`, { selected: selected === i }]}
        onclick={() => toggle(i)}
        title="{s.label}: {s.value}"
      >{s.hex}</button>
    {/each}
  </div>

  <div class={["parsed-list", { "has-selection": selected !== null }]}>
    {#each slices as s, i}
      <button
        type="button"
        class={["parsed-row", `slice-c${i % 6}`, { selected: selected === i }]}
        onclick={() => toggle(i)}
      >
        <span class="parsed-swatch" aria-hidden="true"></span>
        <span class="parsed-off">+{s.offset}{s.length > 1 ? `..${s.offset + s.length - 1}` : ""}</span>
        <span class="parsed-label">{s.label}</span>
        <span class="parsed-val">{s.value}</span>
      </button>
    {/each}
  </div>
{:else if hex}
  <div class="byte-stream"><span class="byte-chunk">{hex}</span></div>
{/if}
