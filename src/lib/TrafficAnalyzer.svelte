<script lang="ts">
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import PacketInspector from "./PacketInspector.svelte";
  import { groupTraffic, type TrafficEntry } from "./core/traffic-analyzer.ts";

  let { entries, onClear }: { entries: TrafficEntry[]; onClear: () => void } = $props();

  let mode = $state<"grouped" | "raw">("grouped");
  let filter = $state<"all" | "miot" | "auth" | "adv">("all");

  const grouped = $derived(groupTraffic(entries));
  const filteredGroups = $derived(grouped.filter(g => filter === "all" || g.category === filter));
  const filteredRaw = $derived(entries.filter(e => {
    if (filter === "all") return true;
    if (filter === "miot") return e.channel === "MIoT";
    if (filter === "auth") return e.channel === "0x0010" || e.channel === "0x0019";
    return e.direction === "adv";
  }));
  const visibleCount = $derived(mode === "grouped" ? filteredGroups.length : filteredRaw.length);
</script>

<div class="diag-section">
  <div class="section-heading">
    <h3>Bluetooth Traffic ({visibleCount})</h3>
    <div class="traffic-controls">
      <div class="traffic-filters" role="group" aria-label="View mode">
        <button type="button" class={["traffic-filter", { active: mode === "grouped" }]} onclick={() => mode = "grouped"}>Messages</button>
        <button type="button" class={["traffic-filter", { active: mode === "raw" }]} onclick={() => mode = "raw"}>Raw BLE</button>
      </div>
      <div class="traffic-filters" role="group" aria-label="Filter traffic">
        {#each [["all", "All"], ["miot", "MIoT"], ["auth", "Auth"], ["adv", "ADV"]] as [key, label]}
          <button
            type="button"
            class={["traffic-filter", { active: filter === key }]}
            onclick={() => filter = key as typeof filter}
          >{label}</button>
        {/each}
      </div>
      {#if entries.length}
        <button type="button" class="button small icon-btn" onclick={onClear}><Trash2 size={14}/> Clear</button>
      {/if}
    </div>
  </div>

  {#if mode === "grouped"}
    {#if filteredGroups.length}
      <div class="traffic-list">
        {#each filteredGroups as group (group.id)}
          <details class="traffic-row">
            <summary class="traffic-summary">
              <ChevronRight size={13} class="traffic-chevron"/>
              <span class="traffic-time">{group.time}</span>
              <span class="traffic-dir traffic-dir-{group.direction}">{group.direction.toUpperCase()}</span>
              <span class="traffic-ch">{group.channel}</span>
              <span class="traffic-desc">{group.summary}</span>
              {#if group.wire.length}
                <span class="traffic-wire-badge">{group.wire.length} pkts</span>
              {/if}
            </summary>
            <div class="traffic-detail">
              <PacketInspector hex={group.hex} slices={group.slices}/>
              {#if group.wire.length}
                <details class="traffic-wire">
                  <summary class="traffic-wire-summary">
                    <ChevronRight size={12} class="traffic-chevron"/>
                    <span>BLE transport ({group.wire.length} packet{group.wire.length === 1 ? "" : "s"})</span>
                  </summary>
                  <div class="traffic-wire-list">
                    {#each group.wire as pkt (pkt.id)}
                      <details class="traffic-subrow">
                        <summary class="traffic-summary">
                          <ChevronRight size={12} class="traffic-chevron"/>
                          <span class="traffic-dir traffic-dir-{pkt.direction}">{pkt.direction.toUpperCase()}</span>
                          <span class="traffic-ch">{pkt.channel}</span>
                          <span class="traffic-desc">{pkt.summary}</span>
                        </summary>
                        <div class="traffic-detail">
                          <PacketInspector hex={pkt.hex} slices={pkt.slices}/>
                        </div>
                      </details>
                    {/each}
                  </div>
                </details>
              {/if}
            </div>
          </details>
        {/each}
      </div>
    {:else}
      <p class="hint">{entries.length ? "No messages match this filter." : "No Bluetooth traffic captured yet. Connect to the scale or listen for broadcasts."}</p>
    {/if}
  {:else if filteredRaw.length}
    <div class="traffic-list">
      {#each filteredRaw as entry (entry.id)}
        <details class="traffic-row">
          <summary class="traffic-summary">
            <ChevronRight size={13} class="traffic-chevron"/>
            <span class="traffic-time">{entry.time}</span>
            <span class="traffic-dir traffic-dir-{entry.direction}">{entry.direction.toUpperCase()}</span>
            <span class="traffic-ch">{entry.channel}</span>
            <span class="traffic-desc">{entry.summary}</span>
          </summary>
          <div class="traffic-detail">
            <PacketInspector hex={entry.hex} slices={entry.slices}/>
          </div>
        </details>
      {/each}
    </div>
  {:else}
    <p class="hint">{entries.length ? "No packets match this filter." : "No Bluetooth traffic captured yet. Connect to the scale or listen for broadcasts."}</p>
  {/if}
</div>
