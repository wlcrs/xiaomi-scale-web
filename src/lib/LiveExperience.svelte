<script lang="ts">
  import { onMount } from "svelte";
  import X from "@lucide/svelte/icons/x";
  import Avatar from "./Avatar.svelte";
  import ScaleRippleSvg from "./ScaleRippleSvg.svelte";
  import type { LiveResultStage } from "./metrics.ts";
  import type { Profile, Reading } from "./types.ts";
  let {
    reading,
    onClose,
    notice,
    onDismiss,
    stage = null,
    profiles = [],
    weighingAs = "auto",
    onSelectWeigher = () => {}
  }: {
    reading: Reading;
    onClose: () => void;
    notice: string;
    onDismiss: () => void;
    stage?: LiveResultStage | null;
    profiles?: Profile[];
    weighingAs?: string;
    onSelectWeigher?: (id: string) => void;
  } = $props();
  let dialog: HTMLDialogElement;
  onMount(() => dialog.showModal());
  const rippleState = $derived<"idle" | "measuring" | "stable">(stage !== null || (reading.type !== "broadcast" && reading.stable) ? "stable" : "measuring");
  const rippleColor = $derived(stage?.unit === "%" ? "#a98ac9" : stage?.unit === "bpm" ? "#d98993" : "#8cc4a1");
</script>

<dialog bind:this={dialog} class="live-experience" aria-label="Live weigh-in" oncancel={(event) => { event.preventDefault(); onClose(); }} onkeydown={(event) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } }}>
  <button class="result-close" aria-label="Close live weigh-in" onclick={onClose}><X size={20}/></button>
  {#if notice}<div class="notice overlay-notice" role="alert">{notice}<button class="icon-button" aria-label="Dismiss error" onclick={onDismiss}><X size={16}/></button></div>{/if}
  <div class="live-center">
    <div class={["live-ring", { stable: reading.type !== "broadcast" && reading.stable, "body-fat": stage?.unit === "%", "heart-rate": stage?.unit === "bpm" }]}>
      <ScaleRippleSvg state={rippleState} weightKg={reading.weight} color={rippleColor}/>
      <div class="ring-inner" aria-live="polite">
        {#if stage}<strong>{stage.unit === "%" ? stage.value.toFixed(1) : stage.value.toFixed(0)}</strong><span>{stage.unit}</span>
        {:else}<strong>{reading.weight.toFixed(1)}</strong><span>kg</span>{/if}
      </div>
    </div>
    <p aria-live="polite">{stage?.label ?? reading.status}</p>
    {#if !stage && reading.status === "Stable"}<span class="hint">Keep standing on the scale</span>{/if}
    {#if profiles.length}
      <div class="live-weigher" role="group" aria-label="Who is on the scale?">
        <span class="hint">Who's on the scale?</span>
        <div class="live-weigher-chips">
          <button type="button" class={["person-chip small-chip", { chosen: weighingAs === "auto" }]} aria-pressed={weighingAs === "auto"} onclick={() => onSelectWeigher("auto")}>Auto</button>
          {#each profiles as profile}
            <button type="button" class={["person-chip", { chosen: weighingAs === profile.id }]} aria-pressed={weighingAs === profile.id} onclick={() => onSelectWeigher(profile.id)}>
              <span class="mini-avatar"><Avatar sex={profile.sex}/></span>{profile.name}
            </button>
          {/each}
          <button type="button" class={["person-chip small-chip", { chosen: weighingAs === "visitor" }]} aria-pressed={weighingAs === "visitor"} onclick={() => onSelectWeigher("visitor")}>Visitor</button>
        </div>
      </div>
    {/if}
  </div>
</dialog>
